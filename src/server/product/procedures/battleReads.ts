import { and, asc, desc, eq, exists, getTableColumns, gte, inArray, isNull, lt, ne, notExists, or, sql, type SQL } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'
import { z } from 'zod'
import { reduceBattle, type Command, type LoggedCommand } from '../../../core/battle'
import { BATTLE_DIGEST_VERSION, battleDigest, type BattleDigest } from '../../../core/battleDigest'
import { scoringDraftSchema, scoringMoment } from '../../../core/scoringDraft'
import { PROFILE_NAME_MAX_LENGTH } from '../../../core/profileName'
import { BATTLE_ORDERS } from '../../../core/battleFilter'
import { commandSchema } from '../../../core/commands'
import { standingsViewQuery, compareStandings, currentRating } from '../../../core/standings'
import { isGuestSeat } from '../../../core/newBattle'
import { claimedLog } from '../../../core/guestSession'
import { groupBy, remember } from '../../../core/collections'
import { historyCopy } from '../../../core/historyIds'
import { IMPORT_SOURCES } from '../../../core/importSources'
import { battleResultWriteSchema } from '../../../contracts/battleResults'
import type * as schema from '../../../db/schema'
import { user } from '../../../db/authSchema'
import {
  achievementChecks,
  battleDrafts,
  battleResults,
  battles,
  battleSummaries,
  battleUsers,
  eventBattles,
  groupBattles,
  hiddenListGames,
  practiceOpponents,
  ratingSteps,
  standings as standingRows,
} from '../../../db/schema'
import { SenderError, t, type Context, type RowOf, procedure, readProcedure } from '../runtime'
import {
  dropBattleSummaries,
  finishedAt,
  signalBattle,
  acceptedFriendIds,
  battleInviteIn,
  battleOffLeaderboard,
  createBattleIn,
  decodePayload,
  deleteBattle,
  hasBegun,
  hostOfEvent,
  hostOrganizerIds,
  idInput,
  MAX_ID_LENGTH,
  namedHost,
  privateReaders,
  pageCursorInput,
  removeBattlePlayerIn,
  safeNumber,
  seatPlayerIn,
  stopBattleInviteIn,
  touchBattle,
  touchProduct,
  touchPublic,
  type BattleSync,
} from '.'

type SeatRow = RowOf<typeof schema.battleUsers>

/** A battle's seats in seating order. */
export function seatedFrom(battle: RowOf<typeof schema.battles>, seatRows: readonly SeatRow[], practiceIds: ReadonlySet<string>) {
  const rows = [...seatRows].sort(
    (left, right) => left.side - right.side || (left.joinedAt > right.joinedAt ? 1 : left.joinedAt < right.joinedAt ? -1 : 0),
  )
  const seats = rows.map((seat) => ({
    id: seat.userId,
    side: seat.side,
    // Nobody signs in to a guest seat any more, so the table plays it, even one a guest's device once joined.
    automated: seat.guestName !== undefined || practiceIds.has(seat.userId),
    ...(seat.guestName !== undefined ? { guestName: seat.guestName } : {}),
  }))
  return { battle, rows, seats }
}

async function practiceIdsAmong(ctx: Context, seats: readonly SeatRow[]) {
  return new Set((await ctx.db.practiceOpponents.userId.filterAny([...new Set(seats.map((seat) => seat.userId))])).map((row) => row.userId))
}

/** A battle and its seats in seating order, as every product read names them. */
export async function battleSeats(ctx: Context, battleId: string) {
  const battle = await ctx.db.battles.id.find(battleId)
  if (!battle) throw new SenderError('Battle unavailable')
  const rows = await ctx.db.battleUsers.battleId.filter(battleId)
  return seatedFrom(battle, rows, await practiceIdsAmong(ctx, rows))
}

export type BattleSeats = Awaited<ReturnType<typeof battleSeats>>

export async function battleData(ctx: Context, battleId: string, seated?: BattleSeats) {
  const { battle, rows, seats } = seated ?? (await battleSeats(ctx, battleId))
  return { battle, seats, log: battleLog(await ctx.db.commands.battleId.filter(battleId), rows, parsedIn(ctx)) }
}

type ParsedCommand = { command: Command; operationId?: string } | null
const parsedCommands = new WeakMap<Context, Map<string, ParsedCommand>>()
/** The stored commands this transaction has parsed, by their text, since a write folds its battle's log again as it commits. */
const parsedIn = (ctx: Context) => remember(parsedCommands, ctx, () => new Map<string, ParsedCommand>())

/** A stored command as its schema reads it, or null for one it can't, which every reader leaves out of the log. */
function parsedCommand(stored: string): ParsedCommand {
  const body: unknown = JSON.parse(stored)
  const command = commandSchema.safeParse(body)
  const operationId = (body as { $sync?: Partial<BattleSync> }).$sync?.operationId
  return command.success ? { command: command.data, ...(operationId ? { operationId } : {}) } : null
}

/** A battle's log from its command rows, in order, with each claimed guest seat's commands under the account that claimed it. */
export function battleLog(
  commands: readonly RowOf<typeof schema.commands>[],
  rows: readonly SeatRow[],
  parsed = new Map<string, ParsedCommand>(),
) {
  const written = [...commands]
    .sort((left, right) => left.seq - right.seq)
    .flatMap((row): LoggedCommand[] => {
      const read = remember(parsed, row.body, () => parsedCommand(row.body))
      return read ? [{ seq: row.seq, by: row.userId, at: safeNumber(row.at), ...read }] : []
    })
  // Every product read of a battle passes through here, so no reader sees a claimed guest seat by its old name.
  return claimedLog(
    written,
    rows.flatMap((seat) => (seat.claimedSeat === undefined ? [] : [{ seatId: seat.claimedSeat, userId: seat.userId }])),
  )
}

/** A battle's seats and log with the state they fold to. */
export async function battleState(ctx: Context, battleId: string, seated?: BattleSeats) {
  const { seats, log } = await battleData(ctx, battleId, seated)
  const state = reduceBattle(
    seats.map((seat) => seat.id),
    log,
    seats.map((seat) => seat.side),
    seats.filter((seat) => seat.automated).map((seat) => seat.id),
  )
  return { seats, log, state }
}

/** Drops every scoring draft of the battle, except those written for `keep`, so a draft never outlives its prompt. */
export async function dropScoringDrafts(ctx: Context, battleId: string, keep: string | null = null) {
  for (const draft of await ctx.db.scoringDrafts.battleId.filter(battleId))
    if (keep === null || scoringDraftSchema.safeParse(JSON.parse(draft.body)).data?.moment !== keep) {
      await ctx.db.scoringDrafts.key.delete(draft.key)
      signalBattle(ctx, battleId, 'drafts')
    }
}

export const hasScoringDrafts = async (ctx: Context, battleId: string) => (await ctx.db.scoringDrafts.battleId.filter(battleId)).length > 0

/** Appends a command an event's organizer sends to one of its battles, as `commandRefusal`'s `organizer` allows. */
export async function appendOrganizerCommand(
  ctx: Context,
  { battleId, seats, state }: { battleId: string } & Awaited<ReturnType<typeof battleState>>,
  by: string,
  command: Command,
) {
  const seq = state.seq + 1
  await ctx.db.commands.insert({
    key: JSON.stringify([battleId, seq]),
    battleId,
    seq,
    userId: by,
    at: nowMs(ctx),
    body: JSON.stringify(command),
  })
  signalBattle(ctx, battleId, 'log', seq)
  for (const seat of seats) await touchProduct(ctx, seat.id, 'battles')
  await touchBattle(ctx, battleId)
  await dropScoringDrafts(ctx, battleId)
  if (state.status === 'finished') await dropBattleSummaries(ctx, battleId)
}

/** Brings a battle still in setup to its event's chess clock limit; one already begun keeps the clock it started with. */
export async function fixClock(ctx: Context, battleId: string, minutes: number | null, by: string) {
  if (await hasBegun(ctx, battleId)) return
  const battle = { battleId, ...(await battleState(ctx, battleId)) }
  const fixed = battle.state.clockFixed ? (battle.state.settings.clockLimitMinutes ?? null) : null
  if (fixed !== minutes) await appendOrganizerCommand(ctx, battle, by, { kind: 'fix-clock', minutes })
}

export async function fixClocks(ctx: Context, eventId: string, minutes: number | null, by: string) {
  for (const { battleId } of await ctx.db.eventBattles.eventId.filter(eventId)) await fixClock(ctx, battleId, minutes, by)
}

/** What lists read of a battle without its log. */
type BattleSummary = { at: bigint; begun: boolean; finishedAt: bigint | undefined; digest: BattleDigest }

const summaryKey = (battleId: string) => `battle-summary:${battleId}`

async function foldSummary(ctx: Context, seated: BattleSeats): Promise<BattleSummary> {
  const { log, state } = await battleState(ctx, seated.battle.id, seated)
  let at = seated.battle.createdAt
  for (const command of log) if (BigInt(command.at) > at) at = BigInt(command.at)
  const finished = state.status === 'finished' ? log.at(-1)?.at : undefined
  return {
    at,
    begun: state.status !== 'setup',
    finishedAt: finished === undefined ? undefined : BigInt(finished),
    digest: battleDigest(state, log),
  }
}

/** Whether a stored summary still holds: this transaction has not changed the battle, and no other digest version folded it. */
const summaryCurrent = (ctx: Context, row: { battleId: string; version: number }) =>
  row.version === BATTLE_DIGEST_VERSION && !ctx.beforeCommit.has(summaryKey(row.battleId))

/**
 * A stored summary, unless this transaction changed the battle or another digest version folded it. Each seat's copy is
 * read through the history reader (`historyCopy`), since a digest stored before a fold or retired-ID map holds the IDs it
 * read then, and refolding every stored digest for one would cost more than reading them.
 */
function storedSummary(ctx: Context, row: RowOf<typeof schema.battleSummaries> | null | undefined): BattleSummary | undefined {
  if (!row || !summaryCurrent(ctx, row)) return undefined
  const digest = JSON.parse(row.digest) as BattleDigest
  const seats = digest.seats.map((seat) => (seat.copied ? { ...seat, copied: historyCopy(seat.copied) } : seat))
  return { at: row.at, begun: row.begun, finishedAt: row.finishedAt, digest: { ...digest, seats } }
}

/**
 * Refolds the battle's summary just before the transaction commits, once every write to it is in. Every change to a
 * battle's log or seats calls this, so reads never fold or write.
 */
export function resummarize(ctx: Context, battleId: string) {
  ctx.beforeCommit.set(summaryKey(battleId), async () => {
    const battle = await ctx.db.battles.id.find(battleId)
    if (!battle) {
      await ctx.db.battleSummaries.battleId.delete(battleId)
      return
    }
    const rows = await ctx.db.battleUsers.battleId.filter(battleId)
    const summary = await foldSummary(ctx, seatedFrom(battle, rows, await practiceIdsAmong(ctx, rows)))
    const row = {
      battleId,
      at: summary.at,
      begun: summary.begun,
      finishedAt: summary.finishedAt ?? null,
      version: BATTLE_DIGEST_VERSION,
      digest: JSON.stringify(summary.digest),
    }
    await ctx.sql.insert(battleSummaries).values(row).onConflictDoUpdate({ target: battleSummaries.battleId, set: row })
  })
}

export async function battleSummary(ctx: Context, battleId: string) {
  return storedSummary(ctx, await ctx.db.battleSummaries.battleId.find(battleId)) ?? foldSummary(ctx, await battleSeats(ctx, battleId))
}

/** The summaries of those of these battles that exist. */
export async function summariesOf(ctx: Context, battleIds: readonly string[]) {
  const found = new Map<string, BattleSummary>()
  const held = new Set((await ctx.db.battles.id.filterAny(battleIds)).map((battle) => battle.id))
  for (const row of await ctx.db.battleSummaries.battleId.filterAny([...held])) {
    const summary = storedSummary(ctx, row)
    if (summary) found.set(row.battleId, summary)
  }
  for (const battleId of held) if (!found.has(battleId)) found.set(battleId, await battleSummary(ctx, battleId))
  return found
}

/** When each of these battles that exists finished, null for one still being played, without reading its digest. */
export async function finishesOf(ctx: Context, battleIds: readonly string[]) {
  const finishes = new Map<string, number | null>()
  const held = (await ctx.db.battles.id.filterAny([...new Set(battleIds)])).map((battle) => battle.id)
  for (const row of await ctx.db.battleFinishes.battleId.filterAny(held))
    if (summaryCurrent(ctx, row)) finishes.set(row.battleId, row.finishedAt === undefined ? null : safeNumber(row.finishedAt))
  for (const battleId of held) if (!finishes.has(battleId)) finishes.set(battleId, await finishedAt(ctx, battleId))
  return finishes
}

/** When a battle last had a command, or its creation before its first. */
export async function lastActivity(ctx: Context, battleId: string) {
  return (await battleSummary(ctx, battleId)).at
}

/** Battles as a list reads them, in the order given and skipping deleted ones: their seats and digests, without their logs. */
export async function battleCards(ctx: Context, battleIds: readonly string[]) {
  const [battleRows, seatRows, summaryRows, revisions] = await Promise.all([
    ctx.db.battles.id.filterAny(battleIds),
    ctx.db.battleUsers.battleId.filterAny(battleIds),
    ctx.db.battleSummaries.battleId.filterAny(battleIds),
    changeRevisions(ctx, battleIds),
  ])
  const found = new Map(battleRows.map((battle) => [battle.id, battle]))
  const summaries = new Map(summaryRows.map((row) => [row.battleId, row]))
  const practiceIds = await practiceIdsAmong(ctx, seatRows)
  const cards = []
  for (const battleId of battleIds) {
    const battle = found.get(battleId)
    if (!battle) continue
    const seated = seatedFrom(
      battle,
      seatRows.filter((seat) => seat.battleId === battleId),
      practiceIds,
    )
    const summary = storedSummary(ctx, summaries.get(battleId)) ?? (await foldSummary(ctx, seated))
    cards.push({ battle, seats: seated.seats, digest: summary.digest, at: safeNumber(summary.at), revision: revisions.get(battleId) ?? 0 })
  }
  return cards
}

export const battleForOperator = readProcedure({ battleId: t.string() }, async (tx, { battleId }) => {
  return await battleData(tx, battleId)
})

export const newBattle = z.strictObject({
  id: idInput,
  token: idInput,
  userId: idInput,
  allyIds: z.array(idInput).max(3),
  opponentIds: z.array(idInput).max(3),
  guestNames: z.array(z.string().trim().min(1).max(PROFILE_NAME_MAX_LENGTH)).max(2).default([]),
  initialCommands: z.array(commandSchema).max(1_000),
  now: z.number().int().nonnegative(),
  /** A finished battle copied from another tracker, with when each of its commands happened there. */
  imported: z
    .strictObject({
      source: z.enum(IMPORT_SOURCES),
      sourceId: idInput,
      times: z.array(z.number().int().nonnegative()).max(1_000),
      /** Each seat's player in the source, the importing account's first and then the guest's. */
      players: z.tuple([idInput, idInput]),
    })
    .optional(),
  /** Started by its creator alone, with the other places open for players to join. */
  draft: z.boolean().optional(),
  /** The group league fixture this battle plays, which it is linked to as it starts. */
  fixtureKey: z
    .string()
    .max(MAX_ID_LENGTH * 2)
    .optional(),
})

export const createBattle = procedure({ payload: t.string() }, (tx, { payload }) => createBattleIn(tx, [payload]))

export const seatBattlePlayer = procedure({ payload: t.string() }, (tx, { payload }) => seatPlayerIn(tx, [payload]))

export const removeBattlePlayer = procedure({ battleId: t.string(), by: t.string(), userId: t.string() }, (tx, input) =>
  removeBattlePlayerIn(tx, [input.battleId, input.by, input.userId]),
)

export const battleInvite = procedure({ battleId: t.string(), by: t.string(), invite: t.string(), inviteeId: t.string() }, (tx, input) =>
  battleInviteIn(tx, [input.battleId, input.by, input.invite, input.inviteeId || undefined]),
)

export const stopBattleInvite = procedure({ battleId: t.string(), by: t.string() }, (tx, input) =>
  stopBattleInviteIn(tx, [input.battleId, input.by]),
)

/**
 * Keeps the answers to the scoring prompt open now for `draft.playerId`'s side, from whichever seated phone pressed
 * last. Answers written for a moment the battle has already left, such as ones a device kept while offline after the
 * scoring landed, answer `stale` and leave the stored draft alone.
 */
export const saveScoringDraft = procedure({ battleId: t.string(), userId: t.string(), body: t.string() }, async (tx, input) => {
  if (input.body.length > 16_000) throw new SenderError('Scoring draft is too large')
  const draft = decodePayload(scoringDraftSchema, input.body, 'Invalid scoring draft')
  if (!(await tx.db.battleUsers.key.find(JSON.stringify([input.battleId, input.userId])))) throw new SenderError('Battle unavailable')
  const { state } = await battleState(tx, input.battleId)
  if (!state.players.some((player) => player.id === draft.playerId)) throw new SenderError('Battle unavailable')
  if (scoringMoment(state) !== draft.moment) return { outcome: 'stale' }
  const key = JSON.stringify([input.battleId, draft.playerId])
  const row = {
    key,
    battleId: input.battleId,
    playerId: draft.playerId,
    body: JSON.stringify(draft),
    // Kept in microseconds, the unit players' saved drafts already carry.
    updatedAt: tx.now * 1_000n,
  }
  if (await tx.db.scoringDrafts.key.find(key)) await tx.db.scoringDrafts.key.update(row)
  else await tx.db.scoringDrafts.insert(row)
  signalBattle(tx, input.battleId, 'drafts')
  return { outcome: 'saved', updatedAt: safeNumber(row.updatedAt) }
})

/** The unconfirmed scoring answers in a battle, one draft per side's prompt, with when each was last written. */
export const scoringDrafts = readProcedure({ battleId: t.string() }, async (tx, { battleId }) =>
  (await tx.db.scoringDrafts.battleId.filter(battleId)).flatMap((row) => {
    const draft = scoringDraftSchema.safeParse(JSON.parse(row.body))
    return draft.success ? [{ ...draft.data, updatedAt: safeNumber(row.updatedAt) }] : []
  }),
)

/** Whether a battle is a draft, and the link and invitations that fill it. */
export const battleDraftState = readProcedure({ battleId: t.string() }, async (tx, { battleId }) => {
  const invite = await tx.db.battleInvites.battleId.find(battleId)
  return {
    draft: Boolean(await tx.db.battleDrafts.battleId.find(battleId)),
    invite: invite ? { invite: invite.invite, invitedIds: invite.invitedIds } : null,
  }
})

/** The battle a link joins, as a seated player reads it, or null once the link is retired. */
export const battleByInvite = readProcedure({ invite: t.string() }, async (tx, { invite }) => {
  const row = await tx.db.battleInvites.invite.find(invite)
  return row && (await tx.db.battles.id.find(row.battleId)) ? await battleData(tx, row.battleId) : null
})

/** The drafts a player sits in, most recently changed first, as a list reads them. */
export const draftsByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  const rows = await tx.sql
    .select({ battleId: battleSummaries.battleId })
    .from(battleSummaries)
    .innerJoin(battleDrafts, eq(battleDrafts.battleId, battleSummaries.battleId))
    .innerJoin(battleUsers, and(eq(battleUsers.battleId, battleSummaries.battleId), eq(battleUsers.userId, userId)))
    .orderBy(desc(battleSummaries.at), desc(battleSummaries.battleId))
    .limit(10)
  return await battleCards(
    tx,
    rows.map((row) => row.battleId),
  )
})

/** Deletes drafts nobody has changed since `before`, and says how many. */
export const sweepDrafts = procedure({ before: t.u64() }, async (tx, { before }) => {
  let swept = 0
  for (const { battleId } of await tx.db.battleDrafts.iter()) {
    const battle = await tx.db.battles.id.find(battleId)
    // Someone joining is activity too, though it appends no command.
    const joined = (await tx.db.battleUsers.battleId.filter(battleId)).some((seat) => seat.joinedAt >= before)
    if (battle && (joined || (await lastActivity(tx, battleId)) >= before)) continue
    if (battle) await deleteBattle(tx, battleId)
    else await tx.db.battleDrafts.battleId.delete(battleId)
    swept += 1
  }
  return swept
})

/** A battle and who sits in it, for the reads that need no more: its log is most of what a battle holds. */
export const battleSeatsByToken = readProcedure({ token: t.string() }, async (tx, { token }) => {
  const battle = await tx.db.battles.token.find(token)
  return battle ? { battle, seats: (await battleSeats(tx, battle.id)).seats } : null
})

export const battleByToken = readProcedure({ token: t.string() }, async (tx, { token }) => {
  const battle = await tx.db.battles.token.find(token)
  if (!battle) return null
  const data = await battleData(tx, battle.id)
  const seated = data.seats.map((seat) => seat.id)
  return {
    ...data,
    ...((await battleOffLeaderboard(tx, battle.id, seated)) ? { keptOff: true } : {}),
    ...((await tx.db.battleImports.battleId.find(battle.id)) ? { imported: true } : {}),
  }
})

/** How long a battle nobody has started stays in the public and friends feeds after its last command; its players and its event still list it. */
export const UNSTARTED_FEED_MS = 48 * 60 * 60 * 1_000

export const battleFeedQuery = z.strictObject({
  scope: z.enum(['user', 'sealed-event', 'group', 'group-league', 'public', 'friends', 'profile']),
  userId: z.string().max(MAX_ID_LENGTH).nullable(),
  viewerId: z.string().max(MAX_ID_LENGTH).nullable(),
  withUserId: z.string().max(MAX_ID_LENGTH).nullable(),
  hostToken: z.string().max(MAX_ID_LENGTH).nullable(),
  eventToken: z.string().max(MAX_ID_LENGTH).nullable(),
  groupToken: z.string().max(MAX_ID_LENGTH).optional(),
  before: pageCursorInput,
  // Absent for newest first.
  order: z.enum(BATTLE_ORDERS).optional(),
  limit: z.number().int().min(1).max(500),
})

export const battleFeed = readProcedure({ payload: t.string() }, async (tx, { payload }) => {
  if (payload.length > 2_000) throw new SenderError('Invalid battle feed')
  const input = decodePayload(battleFeedQuery, payload, 'Invalid battle feed')
  if (
    ((input.scope === 'user' || input.scope === 'friends' || input.scope === 'profile') && !input.userId) ||
    (input.scope === 'sealed-event' && (!input.hostToken || !input.eventToken)) ||
    ((input.scope === 'group' || input.scope === 'group-league') && !input.groupToken)
  ) {
    throw new SenderError('Invalid battle feed scope')
  }

  const host = input.scope === 'sealed-event' ? await namedHost(tx, input.hostToken!, input.eventToken!) : undefined
  const event = host?.event
  if (input.scope === 'sealed-event' && event?.revealedAt === undefined) return { battles: [], nextCursor: null }
  if (host && (await privateReaders(tx, host))?.includes(input.viewerId ?? '') === false) return { battles: [], nextCursor: null }
  const group = input.groupToken ? await tx.db.groups.token.find(input.groupToken) : undefined
  if ((input.scope === 'group' || input.scope === 'group-league') && !group) return { battles: [], nextCursor: null }
  const pastLeague = input.scope === 'group-league' && input.eventToken ? await tx.db.pastGroupLeagues.id.find(input.eventToken) : undefined
  const league =
    input.scope === 'group-league'
      ? input.eventToken
        ? pastLeague?.groupId === group!.id
          ? pastLeague
          : undefined
        : await tx.db.groupLeagues.groupId.find(group!.id)
      : undefined
  const friendIds = input.scope === 'friends' ? [...(await acceptedFriendIds(tx, input.userId!))] : []
  if ((input.scope === 'group-league' && !league) || (input.scope === 'friends' && !friendIds.length))
    return { battles: [], nextCursor: null }

  const id = battleSummaries.battleId
  const seatedIn = (users: SQL) => inArray(id, tx.sql.select({ id: battleUsers.battleId }).from(battleUsers).where(users))
  const playedIn = (eventId: string) =>
    inArray(id, tx.sql.select({ id: eventBattles.battleId }).from(eventBattles).where(eq(eventBattles.eventId, eventId)))
  const seatedWhere = (condition: SQL) =>
    exists(
      tx.sql
        .select({ one: sql`1` })
        .from(battleUsers)
        .where(and(eq(battleUsers.battleId, id), condition)),
    )
  const inScope = {
    user: () => seatedIn(eq(battleUsers.userId, input.userId!)),
    profile: () => seatedIn(eq(battleUsers.userId, input.userId!)),
    friends: () => seatedIn(inArray(battleUsers.userId, friendIds)),
    'sealed-event': () => playedIn(event!.id),
    'group-league': () => playedIn(league!.id),
    group: () =>
      or(
        inArray(id, tx.sql.select({ id: groupBattles.battleId }).from(groupBattles).where(eq(groupBattles.groupId, group!.id))),
        inArray(
          id,
          tx.sql
            .select({ id: eventBattles.battleId })
            .from(eventBattles)
            .innerJoin(hiddenListGames, eq(hiddenListGames.eventId, eventBattles.eventId))
            .where(eq(hiddenListGames.groupId, group!.id)),
        ),
      ),
    public: () => undefined,
  }[input.scope]()
  const feed = input.scope === 'public' || input.scope === 'friends'
  const excluded = input.scope === 'public' ? input.viewerId : input.userId
  const newest = input.order !== 'oldest'
  const direction = newest ? desc : asc
  const rows = await tx.sql
    .select({ id })
    .from(battleSummaries)
    .where(
      and(
        inScope,
        notExists(
          tx.sql
            .select({ one: sql`1` })
            .from(battleDrafts)
            .where(eq(battleDrafts.battleId, id)),
        ),
        input.scope === 'user' && input.withUserId ? seatedWhere(eq(battleUsers.userId, input.withUserId)) : undefined,
        // Two anti-joins rather than one with an `or`, so each probes its own index.
        feed && excluded
          ? notExists(
              tx.sql
                .select({ one: sql`1` })
                .from(battleUsers)
                .where(and(eq(battleUsers.battleId, id), eq(battleUsers.userId, excluded))),
            )
          : undefined,
        feed
          ? notExists(
              tx.sql
                .select({ one: sql`1` })
                .from(battleUsers)
                .innerJoin(practiceOpponents, eq(practiceOpponents.userId, battleUsers.userId))
                .where(eq(battleUsers.battleId, id)),
            )
          : undefined,
        feed
          ? or(
              gte(battleSummaries.at, nowMs(tx) - BigInt(UNSTARTED_FEED_MS)),
              battleSummaries.begun,
              exists(
                tx.sql
                  .select({ one: sql`1` })
                  .from(eventBattles)
                  .where(eq(eventBattles.battleId, id)),
              ),
            )
          : undefined,
        input.before
          ? newest
            ? sql`(${battleSummaries.at}, ${id}) < (${input.before.at}, ${input.before.id})`
            : sql`(${battleSummaries.at}, ${id}) > (${input.before.at}, ${input.before.id})`
          : undefined,
      ),
    )
    .orderBy(direction(battleSummaries.at), direction(id))
    .limit(input.limit + 1)
  const cards = await battleCards(
    tx,
    rows.slice(0, input.limit).map((row) => row.id),
  )
  const last = cards.at(-1)
  return {
    battles: cards,
    nextCursor: rows.length > input.limit && last ? { at: last.at, id: last.battle.id } : null,
  }
})

/**
 * Each of these battles' `battle_changes` revision, which every change to its log or seats moves, a removed command's
 * included; 0 for one no change has touched since the table began.
 */
async function changeRevisions(ctx: Context, battleIds: readonly string[]) {
  return new Map((await ctx.db.battleChanges.battleId.filterAny(battleIds)).map((row) => [row.battleId, safeNumber(row.revision)]))
}

/** The highest revision `battle_changes` holds, which every battle change moves. */
async function battleChangesRevision(ctx: Context) {
  const [row] = await ctx.sql.execute<{ value: string }>(sql`select coalesce(max(revision), 0) as value from battle_changes`)
  return BigInt(row!.value)
}

/** The revision every battle change moves, read without indexing anything, so a reader learns whether any battle changed. */
export const battleChangesRevisionNow = readProcedure({}, async (tx) => battleChangesRevision(tx))

/**
 * The battles whose log or seats changed after revision `after`, deleted ones included after a nonzero cursor, and the
 * revision read up to.
 * Read from zero, it first indexes the battles older than `battle_changes`.
 */
export const battleChanges = procedure({ after: t.u64() }, async (tx, { after }) => {
  if (after === 0n)
    for (const battle of await tx.db.battles.iter())
      if (!(await tx.db.battleChanges.battleId.find(battle.id))) await touchBattle(tx, battle.id)
  const battleIds: string[] = []
  // A reader from zero holds nothing to evict, so it skips the markers deleted battles leave.
  const revision = await battleChangesRevision(tx)
  // A battle's row holds the revision it last changed at.
  for (const row of await tx.db.battleChanges.revision.from(after + 1n))
    if (after > 0n || (await tx.db.battles.id.find(row.battleId))) battleIds.push(row.battleId)
  return { cursor: revision, battleIds }
})

/** The battles still held among these ids. */
export const battlesForOperator = readProcedure({ battleIds: t.array(t.string()) }, async (tx, { battleIds }) => {
  if (battleIds.length > 500) throw new SenderError('Too many battles')
  const held = []
  for (const battleId of battleIds) if (await tx.db.battles.id.find(battleId)) held.push(await battleData(tx, battleId))
  return held
})

/**
 * Those of these battles the public feed may show as played, with their seats: still held, not a draft, with no practice
 * opponent seated, and not held unfinished by a stored summary of this digest version's, as `battleSummary` reads it.
 * One with no such summary (`stored`) is finished only if its log says so.
 */
async function playedCandidates(ctx: Context, battleIds: readonly string[]) {
  const ids = [...new Set(battleIds)]
  if (!ids.length) return []
  const held = await ctx.db.battles.id.filterAny(ids)
  const summaries = new Map((await ctx.db.battleSummaries.battleId.filterAny(ids)).map((row) => [row.battleId, row]))
  const drafts = new Set((await ctx.db.battleDrafts.battleId.filterAny(ids)).map((row) => row.battleId))
  const seatRows = await ctx.db.battleUsers.battleId.filterAny(ids)
  const practiceIds = await practiceIdsAmong(ctx, seatRows)
  const seatsOf = groupBy(seatRows, (row) => row.battleId)
  return held.flatMap((battle) => {
    const rows = seatsOf.get(battle.id) ?? []
    if (drafts.has(battle.id) || rows.some((row) => practiceIds.has(row.userId))) return []
    const stored = storedSummary(ctx, summaries.get(battle.id))
    // A battle its current summary holds unfinished is left out before its log is read.
    return stored && stored.finishedAt === undefined ? [] : [{ ...seatedFrom(battle, rows, practiceIds), stored }]
  })
}

/**
 * Those of these battles the public feed shows as played (`playedCandidates`), with their seats and logs. One with no
 * summary of this digest version's is folded from the log read here, since a replica on another version may have written
 * the one stored. The same six reads however many battles it is given.
 */
async function playedInPublicAmong(ctx: Context, battleIds: readonly string[]) {
  const candidates = await playedCandidates(ctx, battleIds)
  if (!candidates.length) return []
  const candidateIds = candidates.map(({ battle }) => battle.id)
  const [commandRows, revisions] = await Promise.all([ctx.db.commands.battleId.filterAny(candidateIds), changeRevisions(ctx, candidateIds)])
  const commandsOf = groupBy(commandRows, (row) => row.battleId)
  return candidates.flatMap(({ stored, ...seated }) => {
    const log = battleLog(commandsOf.get(seated.battle.id) ?? [], seated.rows)
    const finished = stored
      ? stored.finishedAt !== undefined
      : reduceBattle(
          seated.seats.map((seat) => seat.id),
          log,
          seated.seats.map((seat) => seat.side),
          seated.seats.filter((seat) => seat.automated).map((seat) => seat.id),
        ).status === 'finished'
    return finished ? [{ ...seated, log, revision: revisions.get(seated.battle.id) ?? 0 }] : []
  })
}

export const playedInPublic = async (ctx: Context, battleId: string) => (await playedInPublicAmong(ctx, [battleId])).length > 0

/**
 * Those of these battles the public feed still shows `viewerId` as played, with their logs, at most 500, in the same few
 * reads however many: a feed page or digest read earlier may since have been reopened, hidden or joined by a practice
 * opponent. An empty `viewerId` reads for nobody in particular.
 */
export const playedBattlesForOperator = readProcedure(
  { battleIds: t.array(t.string()), viewerId: t.string() },
  async (tx, { battleIds, viewerId }) => {
    if (battleIds.length > 500) throw new SenderError('Too many battles')
    // The public feed leaves out the battles its reader sat in, so their armies are never theirs to discover.
    const played = (await playedInPublicAmong(tx, battleIds)).filter(({ rows }) => !rows.some((seat) => seat.userId === viewerId))
    return played.map(({ battle, seats, log, revision }) => ({ battle, seats, log, revision }))
  },
)

/**
 * The `battle_changes` revision of each of these battles `playedBattlesForOperator` would give this reader, told from its
 * stored summary without its log; a battle with no summary of this digest version's is left out, since only its log can tell.
 */
export const playedRevisionsForOperator = readProcedure(
  { battleIds: t.array(t.string()), viewerId: t.string() },
  async (tx, { battleIds, viewerId }) => {
    if (battleIds.length > 500) throw new SenderError('Too many battles')
    const played = (await playedCandidates(tx, battleIds)).filter(
      ({ stored, rows }) => stored && !rows.some((seat) => seat.userId === viewerId),
    )
    const revisions = await changeRevisions(
      tx,
      played.map(({ battle }) => battle.id),
    )
    return played.map(({ battle }) => ({ battleId: battle.id, revision: revisions.get(battle.id) ?? 0 }))
  },
)

/** Refolds up to `limit` battles whose summary is missing or from another digest version, and says how many. */
export const refreshBattleSummaries = procedure({ limit: t.u32() }, async (tx, { limit }) => {
  const stale = await tx.sql
    .select({ id: battles.id })
    .from(battles)
    .leftJoin(battleSummaries, eq(battleSummaries.battleId, battles.id))
    .where(or(isNull(battleSummaries.battleId), ne(battleSummaries.version, BATTLE_DIGEST_VERSION)))
    .limit(limit)
  for (const { id } of stale) resummarize(tx, id)
  return stale.length
})

export const STANDINGS = 'standings'
export const ACHIEVEMENTS = 'achievements'
/** How long one server holds the standings refresh before another may take it over. */
export const STANDINGS_HOLD_MS = 120_000n
/** How long ratings another catalogue's armies named are left alone, so two releases serving through a deploy do not take turns replaying. */
export const VERSIONS_SETTLE_MS = 600_000n
export const RESULTS_PER_WRITE = 500
export const STEPS_PER_WRITE = 2_000

export async function derivedState(ctx: Context, name: string) {
  const current = await ctx.db.derivedState.name.find(name)
  if (current) return current
  const created: RowOf<typeof schema.derivedState> = {
    name,
    cursor: 0n,
    seen: 0n,
    version: '',
    ratings: '',
    versionsAt: 0n,
    ratingsFrom: undefined,
    replays: 0n,
    holder: '',
    heldUntil: 0n,
  }
  await ctx.db.derivedState.insert(created)
  return created
}

export function nowMs(ctx: Context) {
  return ctx.now
}

/** The standings state, refusing a server that no longer holds the refresh, and holding it a while longer for one that does. */
export async function heldStandings(ctx: Context, holder: string) {
  const state = await derivedState(ctx, STANDINGS)
  if (!holder || state.holder !== holder) throw new SenderError('Standings refresh not held')
  const held = { ...state, heldUntil: nowMs(ctx) + STANDINGS_HOLD_MS }
  await ctx.db.derivedState.name.update(held)
  return held
}

/**
 * Rises with every write that can change a stored result or rating, and with every refresh that changed one, so a refresh
 * is needed only once it has moved and a server can hold one leaderboard read until it does.
 */
export const standingsRevision = async (ctx: Context) => (await ctx.db.publicRevisions.scope.find('standings'))?.revision ?? 0n

/** Ratings must be replayed from this finish on; the count tells a refresh that read an earlier ask that another came since. */
export async function replayRatingsFrom(ctx: Context, from: bigint) {
  const state = await derivedState(ctx, STANDINGS)
  await ctx.db.derivedState.name.update({
    ...state,
    ratingsFrom: state.ratingsFrom === undefined || from < state.ratingsFrom ? from : state.ratingsFrom,
    replays: state.replays + 1n,
  })
}

/** Whether a battle counts for the leaderboard turns on who is a practice opponent, so every rating replays and their opponents' medals are checked again. */
export async function practiceChanged(ctx: Context, userId: string) {
  await replayRatingsFrom(ctx, 0n)
  for (const seat of await ctx.db.battleUsers.userId.filter(userId)) {
    // Whether the table plays a seat is in each digest.
    resummarize(ctx, seat.battleId)
    // A battle with a practice opponent seated is nobody else's to watch.
    await dropBattleSummaries(ctx, seat.battleId)
    const seated = await ctx.db.battleUsers.battleId.filter(seat.battleId)
    await recheckAchievements(
      ctx,
      seated.map((other) => other.userId),
      true,
    )
  }
}

/** The accounts among `ids`, or every account. */
async function accountIds(ctx: Context, ids?: readonly string[]) {
  const rows = await ctx.sql
    .select({ id: user.id })
    .from(user)
    .where(ids && inArray(user.id, [...ids]))
  return rows.map((row) => row.id)
}

/**
 * A write that could change what these players have earned; `signal` tells their devices to look, for writes no other signal
 * reports. Guests and deleted accounts have no account to read medals for.
 */
export async function recheckAchievements(ctx: Context, userIds: string | Iterable<string>, signal = false) {
  const asked = [...new Set(typeof userIds === 'string' ? [userIds] : userIds)].filter((userId) => !isGuestSeat(userId))
  const held = asked.length ? await accountIds(ctx, asked) : []
  if (!held.length) return
  await ctx.sql
    .insert(achievementChecks)
    // One order for every writer, so two rechecks sharing players queue rather than deadlock.
    .values(held.sort().map((userId) => ({ userId, revision: 1n, checked: 0n, quiet: false })))
    .onConflictDoUpdate({ target: achievementChecks.userId, set: { revision: sql`${achievementChecks.revision} + 1` } })
  if (signal) for (const userId of held) await touchProduct(ctx, userId, 'achievements')
}

/** Everyone whose medals a battle's result can move: its seats, its group's members and its event's players and organizers. */
export async function battleAchievers(ctx: Context, battleId: string, seats: readonly string[]) {
  const users = new Set(seats)
  const link = await ctx.db.eventBattles.battleId.find(battleId)
  const event = link && (await ctx.db.sealedEvents.id.find(link.eventId))
  const host = event && (await hostOfEvent(ctx, event))
  if (host) {
    for (const userId of await hostOrganizerIds(ctx, host)) users.add(userId)
    for (const entry of await ctx.db.sealedEventEntries.eventId.filter(host.event.id)) users.add(entry.userId)
  }
  const groupId = (await ctx.db.groupBattles.battleId.find(battleId))?.groupId ?? (host?.kind === 'group' ? host.group.id : undefined)
  const group = groupId === undefined ? undefined : await ctx.db.groups.id.find(groupId)
  if (group) {
    users.add(group.ownerId)
    for (const member of await ctx.db.groupMembers.groupId.filter(group.id)) users.add(member.userId)
  }
  return users
}

export const storedResult = z.looseObject({ playerIds: z.array(z.string()) })
export const resultWrite = z.object({
  holder: z.string(),
  results: z.array(battleResultWriteSchema).max(RESULTS_PER_WRITE),
  removed: z.array(z.string()).max(RESULTS_PER_WRITE),
})
export const stepWrite = z.object({
  holder: z.string(),
  from: z.number().int().nonnegative(),
  first: z.boolean(),
  steps: z
    .array(
      z.object({
        table: z.string(),
        playerId: z.string(),
        battleId: z.string(),
        finishedAt: z.number().int().nonnegative(),
        mu: z.number(),
        sigma: z.number(),
        rating: z.number().int(),
        change: z.number().int(),
        battles: z.number().int().nonnegative(),
        won: z.number().int().nonnegative(),
        lost: z.number().int().nonnegative(),
        drawn: z.number().int().nonnegative(),
        points: z.number(),
      }),
    )
    .max(STEPS_PER_WRITE),
})

export type RatingStep = RowOf<typeof schema.ratingSteps>

export const laterStep = (one: { finishedAt: bigint; battleId: string }, other: { finishedAt: bigint; battleId: string }) =>
  one.finishedAt > other.finishedAt || (one.finishedAt === other.finishedAt && one.battleId > other.battleId)

/** Newest first, as `laterStep` orders two steps: IDs compare by code point rather than by the database's language. */
const newestStep = [desc(ratingSteps.finishedAt), sql`${ratingSteps.battleId} collate "C" desc`] as const

/** `values` as one parameter, since a replay names more players than a statement takes parameters. */
const anyOf = (column: PgColumn, values: readonly string[]) => sql`${column} = any(${sql.param(values)}::text[])`

/** Points each of these holders' rows at their latest step, or removes the row of one who has none left. */
async function settleStandings(ctx: Context, holders: readonly string[]) {
  await ctx.sql.delete(standingRows).where(anyOf(standingRows.holder, holders))
  await ctx.sql.insert(standingRows).select(
    ctx.sql
      // Named in the order `standings` declares them, which an insert from a select needs.
      .selectDistinctOn([ratingSteps.holder], {
        holder: ratingSteps.holder,
        table: ratingSteps.table,
        playerId: ratingSteps.playerId,
        battleId: ratingSteps.battleId,
        finishedAt: ratingSteps.finishedAt,
        mu: ratingSteps.mu,
        sigma: ratingSteps.sigma,
        rating: ratingSteps.rating,
        battles: ratingSteps.battles,
        won: ratingSteps.won,
        lost: ratingSteps.lost,
        drawn: ratingSteps.drawn,
        points: ratingSteps.points,
      })
      .from(ratingSteps)
      .where(anyOf(ratingSteps.holder, holders))
      .orderBy(ratingSteps.holder, ...newestStep),
  )
}

export function standingOf({ key: _key, change: _change, ...step }: RatingStep) {
  return step
}

export function standingsAreFresh(
  state: RowOf<typeof schema.derivedState>,
  revision: bigint,
  versions: { results: string; ratings: string },
) {
  return (
    state.version === versions.results && state.ratings === versions.ratings && state.ratingsFrom === undefined && state.seen === revision
  )
}

/**
 * Takes the standings refresh for `holder` unless nothing that could change a result or rating has happened since the last
 * one with these versions, or another server holds it. A new results version rereads every battle; a new ratings version
 * replays every rating. During a deploy two releases can hold different versions, so an older one, one without a catalogue,
 * or one whose catalogue names armies differently from ratings written in the last few minutes reads what is stored
 * rather than undo the other's work.
 */
export const claimStandingsRefresh = procedure({ holder: t.string(), results: t.string(), ratings: t.string() }, async (tx, input) => {
  const state = await derivedState(tx, STANDINGS)
  const standings = await standingsRevision(tx)
  if (standingsAreFresh(state, standings, input)) return { state: 'fresh', standings }
  const now = nowMs(tx)
  const generation = (version: string) => Number(version.split(':')[0]) || 0
  const armies = (version: string) => version.split(':')[1] ?? ''
  const outdated =
    generation(input.results) < generation(state.version) ||
    generation(input.ratings) < generation(state.ratings) ||
    // A server without a catalogue names no armies, which would drop every army's table.
    (armies(input.ratings) === '' && armies(state.ratings) !== '') ||
    (generation(input.ratings) === generation(state.ratings) &&
      armies(input.ratings) !== armies(state.ratings) &&
      armies(state.ratings) !== '' &&
      state.versionsAt + VERSIONS_SETTLE_MS > now)
  if ((state.holder !== input.holder && state.heldUntil > now) || outdated) return { state: 'busy', standings }
  const claimed = { ...state, holder: input.holder, heldUntil: now + STANDINGS_HOLD_MS }
  if (state.version !== input.results) {
    claimed.cursor = 0n
    // Read from zero, battle_changes leaves out deleted battles, so their results go here.
    for (const row of await tx.db.battleResults.iter())
      if (!(await tx.db.battles.id.find(row.battleId))) {
        await tx.db.battleResults.battleId.delete(row.battleId)
        if (claimed.ratingsFrom === undefined || row.finishedAt < claimed.ratingsFrom) claimed.ratingsFrom = row.finishedAt
      }
  }
  if (state.ratings !== input.ratings) {
    claimed.ratingsFrom = 0n
    claimed.replays += 1n
  }
  await tx.db.derivedState.name.update(claimed)
  return {
    state: 'claimed',
    cursor: claimed.cursor,
    ratingsFrom: claimed.ratingsFrom ?? null,
    replays: claimed.replays,
    standings,
  }
})

/**
 * Stores the results the refresh folded and drops those of battles no longer finished. Each result that changed moves
 * the replay point back to its finish and has everyone whose medals it can move checked again. Answers the replay point,
 * how often a replay was asked for, and whether any result changed.
 */
export const saveBattleResults = procedure({ payload: t.string() }, async (tx, { payload }) => {
  const input = decodePayload(resultWrite, payload, 'Invalid battle results')
  await heldStandings(tx, input.holder)
  const ids = [...input.results.map((row) => row.battleId), ...input.removed]
  const held = new Map((await tx.db.battleResults.battleId.filterAny(ids)).map((row) => [row.battleId, row]))
  const removed = input.removed.filter((battleId) => held.has(battleId))
  const written = input.results.map((row) => ({
    ...row,
    finishedAt: BigInt(row.finishedAt),
    playedMs: row.playedMs === null ? null : BigInt(row.playedMs),
  }))
  if (removed.length) await tx.sql.delete(battleResults).where(inArray(battleResults.battleId, removed))
  if (written.length)
    await tx.sql
      .insert(battleResults)
      .values(written)
      .onConflictDoUpdate({
        target: battleResults.battleId,
        set: {
          finishedAt: sql`excluded.finished_at`,
          result: sql`excluded.result`,
          handPoints: sql`excluded.hand_points`,
          playedMs: sql`excluded.played_ms`,
        },
      })
  let from: bigint | undefined
  const achievers = new Set<string>()
  const after = new Map(written.map((row) => [row.battleId, row]))
  for (const battleId of new Set([...after.keys(), ...removed])) {
    const rows = [held.get(battleId), after.get(battleId)]
    if (rows[0]?.result === rows[1]?.result && rows[0]?.finishedAt === rows[1]?.finishedAt) continue
    const moved = rows.flatMap((row) => row ?? [])
    for (const row of moved) if (from === undefined || row.finishedAt < from) from = row.finishedAt
    const seats = moved.flatMap((row) => storedResult.parse(JSON.parse(row.result)).playerIds)
    for (const userId of await battleAchievers(tx, battleId, seats)) achievers.add(userId)
  }
  if (from !== undefined) await replayRatingsFrom(tx, from)
  await recheckAchievements(tx, achievers, true)
  const state = await derivedState(tx, STANDINGS)
  return { ratingsFrom: state.ratingsFrom ?? null, replays: state.replays, changed: from !== undefined }
})

/** Stored results that finished after the one named, oldest first, a page at a time; an empty id starts at `afterAt` itself. */
export const battleResultsAfter = readProcedure({ afterAt: t.u64(), afterId: t.string(), limit: t.u32() }, async (tx, input) => {
  const after = { finishedAt: input.afterAt, battleId: input.afterId }
  const rows = (await tx.db.battleResults.finishedAt.from(input.afterAt))
    .filter((row) => laterStep(row, after))
    .sort((one, other) => (laterStep(one, other) ? 1 : -1))
    .slice(0, Math.min(input.limit, 5_000))
  return rows
})

/** Each of these players' latest step in each table before `from`, which a replay from there starts them on. */
export const ratingsBefore = readProcedure({ from: t.u64(), playerIds: t.array(t.string()) }, async (tx, input) => {
  if (input.playerIds.length > 500) throw new SenderError('Too many players')
  const latest = await tx.sql
    .selectDistinctOn([ratingSteps.holder])
    .from(ratingSteps)
    .where(and(anyOf(ratingSteps.playerId, input.playerIds), lt(ratingSteps.finishedAt, input.from)))
    .orderBy(ratingSteps.holder, ...newestStep)
  return latest.map(standingOf)
})

/**
 * Writes replayed steps in the order their battles finished. The first write of a replay drops every step from `from` on,
 * and each write points the players it moves at their latest step.
 */
export const saveRatingSteps = procedure({ payload: t.string() }, async (tx, { payload }) => {
  const input = decodePayload(stepWrite, payload, 'Invalid rating steps')
  await heldStandings(tx, input.holder)
  const rows = input.steps.map(({ battleId, playerId, finishedAt: finished, ...step }) => ({
    ...step,
    key: JSON.stringify([step.table, playerId, battleId]),
    holder: JSON.stringify([step.table, playerId]),
    battle_id: battleId,
    player_id: playerId,
    finished_at: finished,
  }))
  const holders = new Set(rows.map((row) => row.holder))
  if (input.first)
    for (const { holder } of await tx.sql
      .delete(ratingSteps)
      .where(gte(ratingSteps.finishedAt, BigInt(input.from)))
      .returning({ holder: ratingSteps.holder }))
      holders.add(holder)
  if (rows.length) {
    const keys = rows.map((row) => row.key)
    await tx.sql.delete(ratingSteps).where(anyOf(ratingSteps.key, keys))
    // One parameter for them all: naming each value cost the thread more than rating the battles did. The columns are named,
    // so one a later release adds takes its default while this release still serves.
    const columns = sql.join(
      Object.values(getTableColumns(ratingSteps)).map((column) => sql.identifier(column.name)),
      sql`, `,
    )
    await tx.sql.execute(
      sql`insert into ${ratingSteps} (${columns})
        select ${columns} from json_populate_recordset(null::${ratingSteps}, ${JSON.stringify(rows)}::text::json)`,
    )
  }
  if (holders.size) await settleStandings(tx, [...holders])
  return true
})

/**
 * Records how far the refresh read, the standings revision it claimed at and its versions, then lets go of it. The replay
 * point clears only if nothing asked for another replay since the refresh last read it. A refresh that changed anything
 * raises the standings signal, so readers that found it busy, and their clients, read again.
 */
export const finishStandingsRefresh = procedure(
  {
    holder: t.string(),
    cursor: t.u64(),
    seen: t.u64(),
    results: t.string(),
    ratings: t.string(),
    replayed: t.bool(),
    replays: t.u64(),
    changed: t.bool(),
  },
  async (tx, input) => {
    const state = await heldStandings(tx, input.holder)
    const versioned = state.version !== input.results || state.ratings !== input.ratings
    await tx.db.derivedState.name.update({
      ...state,
      cursor: input.cursor,
      seen: input.seen,
      version: input.results,
      ratings: input.ratings,
      versionsAt: versioned ? nowMs(tx) : state.versionsAt,
      ratingsFrom: input.replayed && state.replays === input.replays ? undefined : state.ratingsFrom,
      holder: '',
      heldUntil: 0n,
    })
    if (input.replayed || input.changed) await touchPublic(tx, 'standings')
    return (await standingsRevision(tx)).toString()
  },
)

/** A stored standing as a table lists it at `now`. */
export const standingRow = (
  row: {
    playerId: string
    mu: number
    sigma: number
    battles: number
    won: number
    lost: number
    drawn: number
    points: number
    finishedAt: bigint
  },
  now: number,
) => ({
  id: row.playerId,
  name: '',
  image: null,
  rating: currentRating(row, safeNumber(row.finishedAt), now),
  battles: row.battles,
  won: row.won,
  lost: row.lost,
  drawn: row.drawn,
  points: row.points,
  lastPlayed: safeNumber(row.finishedAt),
})

/** Every table's players who played since `activeSince`, best first, the first `limit` of each, and how many seats each table has rated. */
export const leaderboard = readProcedure({ activeSince: t.u64(), limit: t.u32() }, async (tx, input) => {
  const tables = new Map<string, { seats: number; rows: ReturnType<typeof standingRow>[] }>()
  const now = safeNumber(nowMs(tx))
  for (const row of await tx.db.standings.iter()) {
    const held = tables.get(row.table) ?? { seats: 0, rows: [] }
    tables.set(row.table, held)
    held.seats += row.battles
    if (row.finishedAt >= input.activeSince) held.rows.push(standingRow(row, now))
  }
  return [...tables].flatMap(([name, { seats, rows }]) =>
    rows.length ? [{ table: name, seats, players: rows.length, rows: rows.sort(compareStandings).slice(0, input.limit) }] : [],
  )
})

/** Where one player sits in each table they are ranked in and played in since `activeSince`, and their overall rating after each counted battle. */
export const playerStandings = readProcedure(
  { userId: t.string(), activeSince: t.u64() },
  async (tx, input) => await playerStandingsFor(tx, input),
)

export async function playerStandingsFor(tx: Context, input: { userId: string; activeSince: bigint }) {
  const now = safeNumber(nowMs(tx))
  const places = []
  for (const own of await tx.db.standings.playerId.filter(input.userId)) {
    if (own.finishedAt < input.activeSince) continue
    const standing = standingRow(own, now)
    let place = 1
    let of = 0
    for (const row of await tx.db.standings.table.filter(own.table)) {
      if (row.finishedAt < input.activeSince) continue
      of += 1
      if (row.playerId !== own.playerId && compareStandings(standingRow(row, now), standing) < 0) place += 1
    }
    places.push({ table: own.table, place, of, standing })
  }
  const history = (await tx.db.ratingSteps.playerId.filter(input.userId))
    .filter((step) => step.table === '')
    .sort((one, other) => (laterStep(one, other) ? 1 : -1))
    .map((step) => ({ at: safeNumber(step.finishedAt), rating: step.rating }))
  return { places, history }
}

/** How far each of these battles moved each seat's overall rating, for the battles the leaderboard counts. */
export const ratingChanges = readProcedure({ tokens: t.array(t.string()) }, async (tx, { tokens }) => await ratingChangesFor(tx, tokens))

export async function ratingChangesFor(tx: Context, tokens: readonly string[]) {
  if (tokens.length > 500) throw new SenderError('Too many battles')
  const changes = []
  for (const token of tokens) {
    const battle = await tx.db.battles.token.find(token)
    const steps = battle ? (await tx.db.ratingSteps.battleId.filter(battle.id)).filter((step) => step.table === '') : []
    if (steps.length) changes.push({ token, changes: Object.fromEntries(steps.map((step) => [step.playerId, step.change])) })
  }
  return changes
}

/** The stored results of every finished battle this player sits in. */
export const battleResultsByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  const seats = await tx.db.battleUsers.userId.filter(userId)
  const results = await tx.db.battleResults.battleId.filterAny(seats.map((seat) => seat.battleId))
  const byBattle = new Map(results.map((row) => [row.battleId, row]))
  return seats.flatMap((seat) => byBattle.get(seat.battleId) ?? [])
})

/** A player's stored medals, and whether a write since their last check could have changed them. */
export const achievementStatus = readProcedure({ userId: t.string() }, async (tx, { userId }) => await achievementStatusFor(tx, userId))

export async function achievementStatusFor(tx: Context, userId: string) {
  const check = await tx.db.achievementChecks.userId.find(userId)
  return {
    revision: check?.revision ?? 0n,
    checked: check?.checked ?? 0n,
    earned: (await tx.db.earnedAchievements.userId.filter(userId)).flatMap(({ achievementId, earnedAt, held, seen }) =>
      held ? [{ achievementId, earnedAt: earnedAt ?? null, seen }] : [],
    ),
  }
}

/** Reads a view with the freshness check in the same transaction; a miss leaves the refresh to the caller. */
export const currentStandingsView = procedure(
  { results: t.string(), ratings: t.string(), payload: t.string() },
  async (tx, { payload, ...versions }) => {
    const view = decodePayload(standingsViewQuery, payload, 'Invalid standings view')
    const state = await tx.db.derivedState.name.find(STANDINGS)
    if (!state || !standingsAreFresh(state, await standingsRevision(tx), versions)) return null
    if (view.kind === 'achievements') return await achievementStatusFor(tx, view.userId)
    if (view.kind === 'changes') return await ratingChangesFor(tx, view.tokens)
    return await playerStandingsFor(tx, { userId: view.userId, activeSince: BigInt(view.activeSince) })
  },
)

export const achievementWrite = z.object({
  userId: z.string(),
  revision: z.number().int().nonnegative(),
  definitions: z.string(),
  earned: z.array(z.object({ achievementId: z.string(), earnedAt: z.number().int().nonnegative().nullable() })).max(500),
})

/**
 * Stores what a check found, unless a write since the revision it started from could have changed it, or it checked
 * against other medals than the ones every player was last checked against. A medal new to the player is unseen unless
 * the check is quiet, and one they no longer hold goes without a word.
 */
export const saveAchievements = procedure({ payload: t.string() }, async (tx, { payload }) => {
  const input = decodePayload(achievementWrite, payload, 'Invalid achievements')
  const check = await tx.db.achievementChecks.userId.find(input.userId)
  if (!check || check.revision !== BigInt(input.revision) || (await derivedState(tx, ACHIEVEMENTS)).version !== input.definitions)
    return false
  const stored = new Map((await tx.db.earnedAchievements.userId.filter(input.userId)).map((row) => [row.achievementId, row]))
  let moved = false
  for (const { achievementId, earnedAt } of input.earned) {
    const at = earnedAt === null ? undefined : BigInt(earnedAt)
    const known = stored.get(achievementId)
    stored.delete(achievementId)
    if (known?.held && known.earnedAt === at) continue
    if (known) await tx.db.earnedAchievements.key.update({ ...known, earnedAt: at, held: true })
    else
      await tx.db.earnedAchievements.insert({
        key: JSON.stringify([input.userId, achievementId]),
        userId: input.userId,
        achievementId,
        earnedAt: at,
        held: true,
        seen: check.quiet,
      })
    moved = true
  }
  for (const row of stored.values())
    if (row.held) {
      await tx.db.earnedAchievements.key.update({ ...row, held: false })
      moved = true
    }
  await tx.db.achievementChecks.userId.update({ ...check, checked: check.revision, quiet: false })
  if (moved) await touchProduct(tx, input.userId, 'achievements')
  return true
})

export const markAchievementsSeen = procedure({ userId: t.string(), achievementIds: t.array(t.string()) }, async (tx, input) => {
  if (input.achievementIds.length > 500) throw new SenderError('Too many achievements')
  let moved = false
  for (const achievementId of input.achievementIds) {
    const row = await tx.db.earnedAchievements.key.find(JSON.stringify([input.userId, achievementId]))
    if (!row?.held || row.seen) continue
    await tx.db.earnedAchievements.key.update({ ...row, seen: true })
    moved = true
  }
  if (moved) await touchProduct(tx, input.userId, 'achievements')
  return moved
})

/** Has every player checked again, quietly, when the medals on offer change, and answers whether they had. */
export const syncAchievementDefinitions = procedure({ version: t.string() }, async (tx, { version }) => {
  const state = await derivedState(tx, ACHIEVEMENTS)
  if (state.version === version) return false
  for (const userId of await accountIds(tx)) {
    await recheckAchievements(tx, userId)
    await tx.db.achievementChecks.userId.update({ ...(await tx.db.achievementChecks.userId.find(userId))!, quiet: true })
  }
  await tx.db.derivedState.name.update({ ...state, version })
  return true
})
