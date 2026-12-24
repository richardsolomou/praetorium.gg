import { count, eq, inArray, max, sql } from 'drizzle-orm'
import { z } from 'zod'
import {
  discoverListSchema,
  rankRosterEngagement,
  ROSTER_ACTIVITY_BATCH_SIZE,
  ROSTER_ENGAGEMENT_WINDOW,
  trendingCursor,
} from '../../../core/rosterTrending'
import type { BattleState, Command } from '../../../core/battle'
import { sealedEventTitle, type SealedEventAdmission } from '../../../core/sealedEvent'
import { hiddenListGameOpen, hiddenListGamePastAt, isGroupOrganizer } from '../../../core/group'
import { isGuestSeat } from '../../../core/newBattle'
import { IMPORT_SOURCES, type ImportSource } from '../../../core/importSources'
import { deletedUser } from '../../../db/authSchema'
import type * as schema from '../../../db/schema'
import { battles, eventBattles, groupBattles, hiddenListGames } from '../../../db/schema'
import { SenderError, t, type Context, type ProductScope, type PublicScope, type RowOf, procedure, readProcedure } from '../runtime'
import {
  battleInvitees,
  battleState,
  clearSquads,
  clearTeamPicks,
  deleteRosterPlans,
  dropCollectionPhoto,
  dropScoringDrafts,
  eventPoints,
  exclusionKey,
  friendshipBetween,
  groupMemberRows,
  holdToSide,
  newBattle,
  nowMs,
  pairingFinished,
  pairingViews,
  practiceChanged,
  recheckAchievements,
  resolveBattleNotices,
  resummarize,
  roundPairings,
  safeNumber,
  sealedEventEntriesFor,
  setLike,
} from '.'

export type { ProductScope, PublicScope } from '../runtime'

export const MAX_ID_LENGTH = 128

export const idInput = z.string().min(1).max(MAX_ID_LENGTH)

export function validId(value: string) {
  return idInput.safeParse(value).success
}

/** The last row of the page before, newest first. */
export const pageCursorInput = z.strictObject({ at: z.number().int().nonnegative(), id: z.string().max(MAX_ID_LENGTH) }).nullable()

/** Parses caller JSON against `inputSchema`, refusing malformed or invalid input with `message`. */
export function decodePayload<S extends z.ZodType>(inputSchema: S, text: string, message: string): z.output<S> {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new SenderError(message)
  }
  const parsed = inputSchema.safeParse(value)
  if (!parsed.success) throw new SenderError(message)
  return parsed.data
}

export const ROSTER_LOANS_PER_ROSTER = 100

/** Scopes whose writes can change a player's medals. Battles move them through their stored results instead. */
export const ACHIEVEMENT_SCOPES = new Set<ProductScope>([
  'rosters',
  'collection',
  'favourites',
  'friends',
  'settings',
  'sealed-events',
  'groups',
  'simulator',
])

export async function touchProduct(ctx: Context, userId: string, ...scopes: ProductScope[]) {
  // Nobody signs in as a guest, so nobody would ever read its revisions or delete them with an account.
  if (isGuestSeat(userId)) return
  const signalled = ctx.signals.users.get(userId) ?? new Set()
  ctx.signals.users.set(userId, signalled)
  for (const scope of scopes) signalled.add(scope)
  if (scopes.some((scope) => ACHIEVEMENT_SCOPES.has(scope))) await recheckAchievements(ctx, userId)
}

export async function touchPublic(ctx: Context, scope: PublicScope) {
  ctx.signals.public.add(scope)
  // Only the standings revision is read back, as the leaderboard's cache key; every other scope is a signal alone.
  if (scope !== 'standings') return
  await bumpRevision(ctx, scope)
}

/** Counts one more change to `scope`, which only ever goes up. */
export async function bumpRevision(ctx: Context, scope: string) {
  const current = await ctx.db.publicRevisions.scope.find(scope)
  if (current) await ctx.db.publicRevisions.scope.update({ ...current, revision: current.revision + 1n })
  else await ctx.db.publicRevisions.insert({ scope, revision: 1n })
}

/**
 * The revision that counts every time the account on another tracker under `key`, an
 * `externalPlayerKey`, is linked or unlinked; kept apart from the public scopes by its prefix.
 */
export const externalRevisionScope = (key: string) => `external-account:${key}`

/**
 * The revision that counts every time the account `userId` holds on `source` changes, linked,
 * replaced or taken by someone else, so a proof shown before then never links in its place.
 */
export const externalUserRevisionScope = (source: ImportSource, userId: string) => `external-user:${JSON.stringify([source, userId])}`

export const engagementKey = z.string().regex(/^[0-9a-f]{64}$/)
export const engagementWindow = BigInt(ROSTER_ENGAGEMENT_WINDOW)

export const recordRosterEngagement = procedure(
  { listKey: t.string(), reader: t.string(), list: t.string(), kept: t.bool() },
  async (ctx, { listKey, reader, list, kept }) => {
    if (!engagementKey.safeParse(listKey).success || !engagementKey.safeParse(reader).success || list.length > 400)
      throw new SenderError('Invalid roster engagement')
    decodePayload(discoverListSchema, list, 'Invalid discovery list')
    const at = nowMs(ctx)
    const key = JSON.stringify([listKey, reader, kept])
    const held = await ctx.db.rosterEngagement.key.find(key)
    if (held) await ctx.db.rosterEngagement.key.update({ ...held, at })
    else await ctx.db.rosterEngagement.insert({ key, listKey, reader, list, kept, at })
    if (!held || held.at <= at - engagementWindow) await touchPublic(ctx, 'discover-activity')
  },
)

export const deleteRosterEngagement = procedure({ reader: t.string() }, async (ctx, { reader }) => {
  if (await ctx.db.rosterEngagement.reader.delete(reader)) await touchPublic(ctx, 'discover-activity')
})

/** Deletes engagement older than the window; the web server calls it hourly. */
export const expireRosterEngagement = procedure({}, async (ctx) => {
  const cutoff = nowMs(ctx) - engagementWindow
  const expired = (await ctx.db.rosterEngagement.iter()).filter((row) => row.at <= cutoff)
  for (const row of expired) await ctx.db.rosterEngagement.key.delete(row.key)
  if (expired.length) await touchPublic(ctx, 'discover-activity')
})

export const rosterEngagementCounts = readProcedure({ keys: t.array(t.string()) }, async (tx, { keys }) => {
  if (keys.length > ROSTER_ACTIVITY_BATCH_SIZE || keys.some((key) => !engagementKey.safeParse(key).success))
    throw new SenderError('Invalid roster engagement keys')
  const cutoff = nowMs(tx) - engagementWindow
  const counts: ({ keeps: number; opens: number } | null)[] = []
  for (const key of keys) {
    let keeps = 0
    let opens = 0
    for (const row of await tx.db.rosterEngagement.listKey.filter(key)) {
      if (row.at <= cutoff) continue
      if (row.kept) keeps++
      else opens++
    }
    counts.push(keeps || opens ? { keeps, opens } : null)
  }
  return counts
})

export const rankedRosterActivity = readProcedure({ before: t.string() }, async (tx, { before }) => {
  const cursor = decodePayload(trendingCursor.nullable(), before, 'Invalid roster activity cursor')
  const at = nowMs(tx)
  const asOf = cursor ? Math.min(cursor.asOf, safeNumber(at)) : safeNumber(at)
  // The table holds little beyond the window, as expired rows are deleted hourly, so a scan costs about what a range would.
  const since = BigInt(asOf) - engagementWindow
  return rankRosterEngagement(
    (await tx.db.rosterEngagement.iter()).filter((row) => row.at > since),
    asOf,
    cursor,
  )
})

/**
 * Tells a battle's open screens what changed. `seq` is the command an append ends the log on, so a screen already holding
 * it skips the refetch; a change without one (a deleted command or battle) always refetches.
 */
export function signalBattle(ctx: Context, battleId: string, change: 'log' | 'drafts' | 'rules', seq?: number) {
  ctx.signals.battles.set(battleId, (ctx.signals.battles.get(battleId) ?? new Set()).add(change))
  if (change !== 'log') return
  const held = ctx.signals.seqs.get(battleId)
  ctx.signals.seqs.set(battleId, seq === undefined || held === null ? null : Math.max(seq, held ?? 0))
}

/** A battle's log or seats changed: its feeds refetch, and `battleChanges` hands it to the leaderboard again. */
export async function touchBattle(ctx: Context, battleId: string) {
  await touchPublic(ctx, 'battles')
  // Allocated inside the serializable transaction, not from a sequence, so revisions commit in order without gaps and a
  // `battleChanges` reader that has read up to revision n never sees a smaller one commit later; concurrent writers retry.
  const revision =
    BigInt((await ctx.sql.execute<{ value: string }>(sql`select coalesce(max(revision), 0) as value from battle_changes`))[0]!.value) + 1n
  await ctx.db.battleChanges.battleId.delete(battleId)
  await ctx.db.battleChanges.insert({ battleId, revision })
  resummarize(ctx, battleId)
}

export function touchAdmin(ctx: Context) {
  ctx.signals.admin = true
}

export async function touchFriends(ctx: Context, leftId: string, rightId: string) {
  await touchProduct(ctx, leftId, 'friends', 'onboarding')
  await touchProduct(ctx, rightId, 'friends', 'onboarding')
}

export type RosterLoan = RowOf<typeof schema.rosterLoans>

export async function endLoan(ctx: Context, loan: RosterLoan) {
  await ctx.db.rosterLoans.key.delete(loan.key)
  await touchProduct(ctx, loan.ownerId, 'rosters')
  await touchProduct(ctx, loan.borrowerId, 'rosters')
}

export async function endLoans(ctx: Context, rosterId: string) {
  for (const loan of await ctx.db.rosterLoans.rosterId.filter(rosterId)) await endLoan(ctx, loan)
}

export async function touchBorrowers(ctx: Context, rosterId: string) {
  for (const loan of await ctx.db.rosterLoans.rosterId.filter(rosterId)) await touchProduct(ctx, loan.borrowerId, 'rosters')
}

/** A loan lasts only while the two players stay friends, so a removed friendship also ends it at the next read. */
export async function activeLoan(ctx: Context, rosterId: string, borrowerId: string) {
  const loan = await ctx.db.rosterLoans.key.find(JSON.stringify([rosterId, borrowerId]))
  return loan && (await friendshipBetween(ctx, loan.ownerId, borrowerId))?.acceptedAt !== undefined ? loan : undefined
}

export type SealedEventRow = RowOf<typeof schema.sealedEvents>
export type TournamentRow = RowOf<typeof schema.tournaments>
export type HiddenListGameRow = RowOf<typeof schema.hiddenListGames>
export type GroupRow = RowOf<typeof schema.groups>

/** Who runs a sealed event and on what terms: a tournament, or the group whose game it is. */
export type EventHost =
  | { kind: 'tournament'; tournament: TournamentRow; event: SealedEventRow }
  | { kind: 'group'; game: HiddenListGameRow; group: GroupRow; event: SealedEventRow }

export async function hostOfEvent(ctx: Context, event: SealedEventRow) {
  return (await hostsOf(ctx, [event])).get(event.id)
}

/** Who hosts each of these events, by event; one whose host is gone is left out. */
export async function hostsOf(ctx: Context, events: readonly SealedEventRow[]) {
  const tournaments = new Map(
    (await ctx.db.tournaments.eventId.filterAny(events.map((event) => event.id))).map((row) => [row.eventId, row]),
  )
  const rest = events.filter((event) => !tournaments.has(event.id))
  const games = new Map((await ctx.db.hiddenListGames.eventId.filterAny(rest.map((event) => event.id))).map((row) => [row.eventId, row]))
  const groupIds = [...new Set([...games.values()].map((game) => game.groupId))]
  const groups = new Map((await ctx.db.groups.id.filterAny(groupIds)).map((row) => [row.id, row]))
  const hosts = new Map<string, EventHost>()
  for (const event of events) {
    const tournament = tournaments.get(event.id)
    const game = games.get(event.id)
    const group = game && groups.get(game.groupId)
    if (tournament) hosts.set(event.id, { kind: 'tournament', tournament, event })
    else if (game && group) hosts.set(event.id, { kind: 'group', game, group, event })
  }
  return hosts
}

/** The event a tournament's token or an event's own token names; a hidden-list game's address is its event's token. */
export async function eventHost(ctx: Context, token: string) {
  return (await eventHosts(ctx, [token])).get(token)
}

/** `eventHost` of each of these tokens, by token; one that names nothing is left out. */
export async function eventHosts(ctx: Context, tokens: readonly string[]) {
  const wanted = [...new Set(tokens)]
  const tournaments = new Map((await ctx.db.tournaments.token.filterAny(wanted)).map((row) => [row.token, row.eventId]))
  const [hosting, named] = await Promise.all([
    ctx.db.sealedEvents.id.filterAny([...tournaments.values()]),
    ctx.db.sealedEvents.token.filterAny(wanted.filter((token) => !tournaments.has(token))),
  ])
  const ids = new Map([...tournaments, ...named.map((event) => [event.token, event.id] as const)])
  const hosts = await hostsOf(ctx, [...hosting, ...named])
  return new Map(
    [...ids].flatMap(([token, id]) => {
      const host = hosts.get(id)
      return host ? [[token, host] as const] : []
    }),
  )
}

/**
 * The event a command or read names. One queued before each event had its own host may name its old league, now its
 * group, beside the event's own token.
 */
export async function namedHost(ctx: Context, token: string, eventToken: string) {
  if (!eventToken) return eventHost(ctx, token)
  const event = await ctx.db.sealedEvents.token.find(eventToken)
  const host = event && (await hostOfEvent(ctx, event))
  return host && [hostToken(host), host.event.token, host.kind === 'group' ? host.group.token : null].includes(token) ? host : undefined
}

/** The address an event's page and its battles' logs name it by. */
export const hostToken = (host: EventHost) => (host.kind === 'tournament' ? host.tournament.token : host.event.token)

export async function tournamentAdminIds(ctx: Context, tournamentId: string) {
  return (await ctx.db.tournamentAdmins.tournamentId.filter(tournamentId)).map((row) => row.userId)
}

/** Everyone who runs an event: a tournament's owner and admins, or the organizers of the group whose game it is. */
export async function hostOrganizerIds(ctx: Context, host: EventHost) {
  if (host.kind === 'tournament') return [host.tournament.ownerId, ...(await tournamentAdminIds(ctx, host.tournament.id))]
  return groupOrganizerIds(ctx, host.group)
}

export async function groupOrganizerIds(ctx: Context, group: GroupRow) {
  const members = await groupMemberRows(ctx, group)
  return members.filter((member) => isGroupOrganizer(group, members, member.userId)).map((member) => member.userId)
}

/** A tournament's own entry rules; a hidden-list game lets its group's members in outright, with no limit beyond the group's. */
export function hostEntryRules(host: EventHost) {
  return host.kind === 'tournament'
    ? { admission: host.tournament.admission as SealedEventAdmission, playerLimit: host.tournament.playerLimit ?? null }
    : { admission: 'automatic' as const, playerLimit: null }
}

/** What an event is called wherever it is named on its own, as `sealedEventTitle` reads it. */
export function eventTitle(host: EventHost) {
  return sealedEventTitle({
    tournament: host.kind === 'tournament' ? host.tournament : null,
    group: host.kind === 'group' ? host.group : null,
    ...eventPoints(host.event),
    pointsBudget: host.event.pointsBudget,
  })
}

export async function touchEvent(ctx: Context, host: EventHost) {
  const users = new Set(await hostOrganizerIds(ctx, host))
  for (const entry of await ctx.db.sealedEventEntries.eventId.filter(host.event.id)) users.add(entry.userId)
  for (const userId of users) await touchProduct(ctx, userId, 'sealed-events', 'onboarding')
  await touchPublic(ctx, 'sealed-events')
  if (host.kind === 'group') await touchGroup(ctx, host.group.id)
}

export async function touchEventById(ctx: Context, eventId: string) {
  const event = await ctx.db.sealedEvents.id.find(eventId)
  const host = event && (await hostOfEvent(ctx, event))
  if (host) await touchEvent(ctx, host)
}

/**
 * Drops the army summaries a battle's seats keep (every seat's, or one player's), when the battle or seat goes or stops
 * being one anyone may watch, so a summary never outlives what it was read from.
 */
export async function dropBattleSummaries(ctx: Context, battleId: string, userId?: string) {
  for (const row of await ctx.db.armySummaries.battleId.filter(battleId))
    if (userId === undefined || row.userId === userId) await ctx.db.armySummaries.key.delete(row.key)
}

export async function deleteBattle(ctx: Context, battleId: string) {
  const seats = await ctx.db.battleUsers.battleId.filter(battleId)
  const eventBattle = await ctx.db.eventBattles.battleId.find(battleId)
  for (const seat of seats) await touchProduct(ctx, seat.userId, 'battles', 'onboarding', 'notifications')
  await resolveBattleNotices(ctx, battleId, [...seats.map((seat) => seat.userId), ...(await battleInvitees(ctx, battleId))])
  await touchBattle(ctx, battleId)
  await touchPublic(ctx, 'standings')
  touchAdmin(ctx)
  if (eventBattle) await touchEventById(ctx, eventBattle.eventId)
  await dropScoringDrafts(ctx, battleId)
  for (const row of await ctx.db.commands.battleId.filter(battleId)) await ctx.db.commands.key.delete(row.key)
  await dropBattleSummaries(ctx, battleId)
  signalBattle(ctx, battleId, 'log')
  for (const seat of seats) await ctx.db.battleUsers.key.delete(seat.key)
  for (const row of await ctx.db.guestSeats.battleId.filter(battleId)) await ctx.db.guestSeats.seatId.delete(row.seatId)
  // A deleted table battle frees its pairing, so the two players can start it again.
  if (eventBattle)
    for (const pairing of await ctx.db.roundPairings.eventId.filter(eventBattle.eventId))
      if (pairing.battleId === battleId) await ctx.db.roundPairings.key.update({ ...pairing, battleId: undefined })
  await ctx.db.eventBattles.battleId.delete(battleId)
  await ctx.db.groupBattles.battleId.delete(battleId)
  await ctx.db.battleImports.battleId.delete(battleId)
  await ctx.db.leaderboardExclusions.key.delete(exclusionKey('battle', battleId))
  await ctx.db.leaderboardReviews.battleId.delete(battleId)
  for (const row of await ctx.db.importedSeats.battleId.filter(battleId)) await ctx.db.importedSeats.key.delete(row.key)
  await ctx.db.battleDrafts.battleId.delete(battleId)
  await ctx.db.battleInvites.battleId.delete(battleId)
  await ctx.db.battles.id.delete(battleId)
}

/** Removes an event and its host with everything sealed, chosen and paired in it; its battles stay. */
export async function deleteHost(ctx: Context, host: EventHost) {
  await touchEvent(ctx, host)
  const eventId = host.event.id
  for (const row of await ctx.db.sealedEventRosterSharing.eventId.filter(eventId)) await ctx.db.sealedEventRosterSharing.key.delete(row.key)
  for (const row of await ctx.db.sealedEventEntries.eventId.filter(eventId)) await ctx.db.sealedEventEntries.key.delete(row.key)
  await clearTeamPicks(ctx, eventId)
  for (const row of await ctx.db.eventBattles.eventId.filter(eventId)) await ctx.db.eventBattles.battleId.delete(row.battleId)
  for (const row of await ctx.db.roundPairings.eventId.filter(eventId)) await ctx.db.roundPairings.key.delete(row.key)
  await clearSquads(ctx, eventId)
  await ctx.db.sealedEvents.id.delete(eventId)
  if (host.kind === 'group') {
    await ctx.db.hiddenListGames.eventId.delete(eventId)
    return
  }
  for (const row of await ctx.db.tournamentAdmins.tournamentId.filter(host.tournament.id)) await ctx.db.tournamentAdmins.key.delete(row.key)
  await ctx.db.tournaments.id.delete(host.tournament.id)
}

export async function touchGroup(ctx: Context, groupId: string) {
  const group = await ctx.db.groups.id.find(groupId)
  if (!group) return
  await touchProduct(ctx, group.ownerId, 'groups')
  for (const member of await ctx.db.groupMembers.groupId.filter(groupId)) await touchProduct(ctx, member.userId, 'groups')
  await touchPublic(ctx, 'groups')
}

export const GROUP_MEMBERS_ONLY = 'every player must be a member of the group'
export const SWISS_RESULT_LOCKED = 'a later round is paired on this result, so only the organizer can reopen it'

/** A Swiss table's round, the latest round paired in its event, and who runs that event, or null for any other battle. */
export async function swissTable(ctx: Context, battleId: string) {
  const link = await ctx.db.eventBattles.battleId.find(battleId)
  if (!link) return null
  const pairings = await ctx.db.roundPairings.eventId.filter(link.eventId)
  const paired = pairings.find((pairing) => pairing.battleId === battleId)
  if (!paired) return null
  const event = await ctx.db.sealedEvents.id.find(link.eventId)
  const host = event && (await hostOfEvent(ctx, event))
  // A running league's fixtures key on the league as an event's tables do on the event; an ended league's are nobody's to change.
  const league = !event ? await ctx.db.groupLeagues.id.find(link.eventId) : undefined
  const group = league && (await ctx.db.groups.id.find(league.groupId))
  const squadRounds = (await ctx.db.squadMatches.eventId.filter(link.eventId)).map((match) => match.round)
  return {
    battleRound: paired.round,
    latestPairedRound: Math.max(...pairings.map((pairing) => pairing.round), ...squadRounds),
    organizerIds: host ? await hostOrganizerIds(ctx, host) : group ? await groupOrganizerIds(ctx, group) : [],
  }
}

export async function isGroupMember(ctx: Context, groupId: string, userId: string) {
  return (await ctx.db.groupMembers.key.find(JSON.stringify([groupId, userId])))?.status === 'accepted'
}

/** A group's hidden-list games, newest first; a league's sealed lists are its own, never one of these. */
export async function hiddenListGameHosts(ctx: Context, group: GroupRow) {
  const games = (await ctx.db.hiddenListGames.groupId.filter(group.id)).filter((game) => game.leagueId === undefined)
  const events = new Map((await ctx.db.sealedEvents.id.filterAny(games.map((game) => game.eventId))).map((event) => [event.id, event]))
  const hosts = games.flatMap((game) => {
    const event = events.get(game.eventId)
    return event ? [{ kind: 'group' as const, game, group, event }] : []
  })
  return hosts.sort(
    (a, b) =>
      Number(b.game.createdAt - a.game.createdAt) || Number(a.game.supersededAt !== undefined) - Number(b.game.supersededAt !== undefined),
  )
}

/** The game holding a league's sealed lists, if the league seals them. */
export async function leagueGameHost(ctx: Context, group: GroupRow, leagueId: string) {
  const game = (await ctx.db.hiddenListGames.groupId.filter(group.id)).find((row) => row.leagueId === leagueId)
  const event = game && (await ctx.db.sealedEvents.id.find(game.eventId))
  return game && event ? { kind: 'group' as const, game, group, event } : undefined
}

/** Operations on a league's sealed lists; joining, revealing and playing go through the league itself. */
export const LEAGUE_GAME_OPERATIONS = new Set(['update', 'submit', 'unseal', 'share-roster', 'dismiss-roster-sharing', 'create-battle'])

type GameHost = Extract<EventHost, { kind: 'group' }>

export async function gamePastAt(ctx: Context, host: GameHost) {
  return (await gamesPastAt(ctx, [host])).get(host.event.id) ?? null
}

/** When each of these games moved or moves to Past, by event, null for one with no such time. */
export async function gamesPastAt(ctx: Context, hosts: readonly GameHost[]) {
  const leagueIds = hosts.flatMap(({ game }) => game.leagueId ?? [])
  const running = new Set((await ctx.db.groupLeagues.id.filterAny(leagueIds)).map((league) => league.id))
  const ended = new Map(
    (await ctx.db.pastGroupLeagues.id.filterAny(leagueIds.filter((id) => !running.has(id)))).map((league) => [league.id, league.endedAt]),
  )
  return new Map(
    hosts.map(({ game, event }): [string, number | null] => {
      // A league's lists stay open while it runs and close when it ends.
      if (game.leagueId !== undefined)
        return [event.id, running.has(game.leagueId) ? null : safeNumber(ended.get(game.leagueId) ?? game.createdAt)]
      return [
        event.id,
        hiddenListGamePastAt({
          playsAt: event.playsAt === undefined ? null : Number(event.playsAt),
          supersededAt: game.supersededAt === undefined ? null : Number(game.supersededAt),
          timeZone: game.timeZone ?? 'UTC',
        }),
      ]
    }),
  )
}

export async function pastHiddenListGame(ctx: Context, host: EventHost) {
  return host.kind === 'group' && !hiddenListGameOpen({ pastAt: await gamePastAt(ctx, host) }, safeNumber(nowMs(ctx)))
}

/** How many battles each of these groups has, counted as `groupBattleIds` lists them, and when the latest began; one without any is left out. */
export async function groupActivities(ctx: Context, groupIds: readonly string[]) {
  const played = ctx.sql
    .select({ groupId: groupBattles.groupId, battleId: groupBattles.battleId })
    .from(groupBattles)
    .where(inArray(groupBattles.groupId, [...groupIds]))
    .union(
      ctx.sql
        .select({ groupId: hiddenListGames.groupId, battleId: eventBattles.battleId })
        .from(eventBattles)
        .innerJoin(hiddenListGames, eq(hiddenListGames.eventId, eventBattles.eventId))
        .where(inArray(hiddenListGames.groupId, [...groupIds])),
    )
    .as('played')
  const rows = await ctx.sql
    .select({ groupId: played.groupId, battleCount: count(), lastBattleAt: max(battles.createdAt) })
    .from(played)
    .leftJoin(battles, eq(battles.id, played.battleId))
    .groupBy(played.groupId)
  return new Map(rows.map(({ groupId, ...activity }) => [groupId, activity]))
}

/** Battles that count for a group: those tagged for it, and those its games started. */
export async function groupBattleIds(ctx: Context, groupId: string) {
  return (await battleIdsByGroup(ctx, [groupId])).get(groupId)!
}

/** `groupBattleIds` of each of these groups. */
export async function battleIdsByGroup(ctx: Context, groupIds: readonly string[]) {
  const [tagged, games] = await Promise.all([
    ctx.db.groupBattles.groupId.filterAny(groupIds),
    ctx.db.hiddenListGames.groupId.filterAny(groupIds),
  ])
  const started = await ctx.db.eventBattles.eventId.filterAny(games.map((game) => game.eventId))
  const ids = new Map(groupIds.map((groupId) => [groupId, [] as string[]]))
  for (const row of tagged) ids.get(row.groupId)!.push(row.battleId)
  const groupOf = new Map(games.map((game) => [game.eventId, game.groupId]))
  for (const row of started) ids.get(groupOf.get(row.eventId)!)!.push(row.battleId)
  return ids
}

/**
 * Moves whenever a battle counting for the group changes, joins it or leaves it: any change touches the battle at a new
 * highest revision, and one leaving without a change elsewhere lowers the count.
 */
export async function groupBattlesRevision(ctx: Context, groupId: string) {
  const ids = new Set(await groupBattleIds(ctx, groupId))
  let latest = 0n
  for (const { revision } of await ctx.db.battleChanges.battleId.filterAny([...ids])) if (revision > latest) latest = revision
  return `${ids.size}:${latest}`
}

/** Groups every seat belongs to, none of them a guest or practice opponent: the groups this battle may count for. */
export async function battleGroupIds(ctx: Context, seats: readonly { id: string; automated: boolean }[]) {
  if (seats.some((seat) => seat.automated || isGuestSeat(seat.id))) return []
  const [first, ...rest] = seats
  if (!first) return []
  const groupIds: string[] = []
  for (const row of await ctx.db.groupMembers.userId.filter(first.id)) {
    if (row.status !== 'accepted') continue
    let shared = true
    for (const seat of rest)
      if (!(await isGroupMember(ctx, row.groupId, seat.id))) {
        shared = false
        break
      }
    if (shared) groupIds.push(row.groupId)
  }
  return groupIds
}

/** The group a league fixture's battle counts for, its league's whether that still runs or has ended; null for any other battle. */
export async function fixtureGroupId(ctx: Context, battleId: string) {
  const link = await ctx.db.eventBattles.battleId.find(battleId)
  if (!link) return null
  const league = (await ctx.db.groupLeagues.id.find(link.eventId)) ?? (await ctx.db.pastGroupLeagues.id.find(link.eventId))
  return league?.groupId ?? null
}

/**
 * Whether a command would take a league fixture out of its league's group, by choosing another, none, or undoing the choice
 * that put it there. A fixture moved out before this was refused plays on, and can only go back.
 */
export async function movesFixture(ctx: Context, battleId: string, state: BattleState, command: Command) {
  const undone = command.kind === 'undo' && state.undoable?.kind === 'set-battle-group'
  if (command.kind !== 'set-battle-group' && !undone) return false
  const groupId = await fixtureGroupId(ctx, battleId)
  if (groupId === null) return false
  return command.kind === 'set-battle-group' ? command.groupId !== groupId : state.groupId === groupId
}

/** Rewrites a battle's group index row from its log, so a choice and its undo both land in the index. */
export async function indexGroupBattle(ctx: Context, battleId: string) {
  const { groupId } = (await battleState(ctx, battleId)).state
  await ctx.db.groupBattles.battleId.delete(battleId)
  if (groupId) await ctx.db.groupBattles.insert({ battleId, groupId })
}

/** A group takes its games with it; their battles stay. */
export async function deleteGroup(ctx: Context, group: GroupRow) {
  for (const host of await hiddenListGameHosts(ctx, group)) await deleteHost(ctx, host)
  const league = await ctx.db.groupLeagues.groupId.find(group.id)
  if (league) await deleteLeague(ctx, league)
  for (const past of await ctx.db.pastGroupLeagues.groupId.filter(group.id)) {
    const game = await leagueGameHost(ctx, group, past.id)
    if (game) await deleteHost(ctx, game)
    await deleteLeagueFixtures(ctx, past.id)
    await ctx.db.pastGroupLeagues.id.delete(past.id)
  }
  await touchGroup(ctx, group.id)
  for (const row of await ctx.db.groupMembers.groupId.filter(group.id)) await ctx.db.groupMembers.key.delete(row.key)
  for (const row of await ctx.db.groupBattles.groupId.filter(group.id)) await ctx.db.groupBattles.battleId.delete(row.battleId)
  await ctx.db.groups.id.delete(group.id)
}

export type LeagueRow = RowOf<typeof schema.groupLeagues>

export const leaguePlayerKey = (leagueId: string, userId: string) => JSON.stringify([leagueId, userId])

export const byJoined = (a: { joinedAt: bigint; userId: string }, b: { joinedAt: bigint; userId: string }) =>
  a.joinedAt < b.joinedAt ? -1 : a.joinedAt > b.joinedAt ? 1 : a.userId.localeCompare(b.userId)

export async function leaguePlayers(ctx: Context, leagueId: string) {
  return (await ctx.db.groupLeaguePlayers.leagueId.filter(leagueId)).sort(byJoined)
}

export async function deleteLeagueFixtures(ctx: Context, leagueId: string) {
  for (const row of await ctx.db.eventBattles.eventId.filter(leagueId)) await ctx.db.eventBattles.battleId.delete(row.battleId)
  for (const row of await ctx.db.roundPairings.eventId.filter(leagueId)) await ctx.db.roundPairings.key.delete(row.key)
}

/** A published league that ends is kept with its fixtures so its table can still be read; a draft has nothing to keep. */
export async function endLeague(ctx: Context, league: LeagueRow) {
  if (league.publishedAt === undefined) return deleteLeague(ctx, league)
  await ctx.db.pastGroupLeagues.insert({
    id: league.id,
    groupId: league.groupId,
    publishedAt: league.publishedAt,
    endedAt: nowMs(ctx),
    players: JSON.stringify((await leaguePlayers(ctx, league.id)).map((row) => ({ userId: row.userId, withdrawn: row.withdrawn }))),
  })
  for (const row of await ctx.db.groupLeaguePlayers.leagueId.filter(league.id)) await ctx.db.groupLeaguePlayers.key.delete(row.key)
  await ctx.db.groupLeagues.id.delete(league.id)
}

/** A league takes its players, sealed lists and fixtures with it; its battles stay. */
export async function deleteLeague(ctx: Context, league: LeagueRow) {
  const group = await ctx.db.groups.id.find(league.groupId)
  const game = group && (await leagueGameHost(ctx, group, league.id))
  if (game) await deleteHost(ctx, game)
  for (const row of await ctx.db.groupLeaguePlayers.leagueId.filter(league.id)) await ctx.db.groupLeaguePlayers.key.delete(row.key)
  await deleteLeagueFixtures(ctx, league.id)
  await ctx.db.groupLeagues.id.delete(league.id)
}

/**
 * Takes a player out of their group's league: out of a draft altogether, or withdrawn from a published one, whose
 * unfinished fixtures become void. A battle still being played leaves its fixture and counts for the group alone.
 */
export async function leaveLeague(ctx: Context, groupId: string, userId: string) {
  const league = await ctx.db.groupLeagues.groupId.find(groupId)
  const row = league && (await ctx.db.groupLeaguePlayers.key.find(leaguePlayerKey(league.id, userId)))
  if (!league || !row || row.withdrawn) return false
  if (league.publishedAt === undefined) {
    await ctx.db.groupLeaguePlayers.key.delete(row.key)
    // In a league that seals lists, a list is how a player is in its draft, so leaving takes it back.
    const group = await ctx.db.groups.id.find(groupId)
    const game = group && (await leagueGameHost(ctx, group, league.id))
    if (game) {
      await ctx.db.sealedEventEntries.key.delete(JSON.stringify([game.event.id, userId]))
      await touchEvent(ctx, game)
    }
    return true
  }
  await ctx.db.groupLeaguePlayers.key.update({ ...row, withdrawn: true })
  for (const fixture of await roundPairings(ctx, league.id))
    if ((fixture.aId === userId || fixture.bId === userId) && fixture.battleId !== undefined && !(await pairingFinished(ctx, fixture))) {
      await ctx.db.eventBattles.battleId.delete(fixture.battleId)
      await ctx.db.roundPairings.key.update({ ...fixture, battleId: undefined })
    }
  return true
}

/** Takes a player who left the group out of its games still sealing lists; a revealed game keeps its record of them. */
export async function leaveHiddenListGames(ctx: Context, group: GroupRow, userId: string) {
  for (const host of await hiddenListGameHosts(ctx, group)) {
    const { event } = host
    const entry = await ctx.db.sealedEventEntries.key.find(JSON.stringify([event.id, userId]))
    if (!entry || event.revealedAt !== undefined) continue
    await holdToSide(ctx, event, entry)
    if (entry.teamId) await clearTeamPicks(ctx, event.id, new Set([entry.teamId]))
    await ctx.db.sealedEventEntries.key.delete(entry.key)
    await touchEvent(ctx, host)
  }
}

export const NOT_A_FIXTURE = 'this battle is not an open fixture of the league'

/** The open fixture a new battle plays: its two players only, both still in the league, counted for its group. */
export async function openFixture(
  ctx: Context,
  key: string,
  battle: Pick<z.infer<typeof newBattle>, 'userId' | 'allyIds' | 'opponentIds' | 'guestNames' | 'initialCommands'>,
) {
  const fixture = await ctx.db.roundPairings.key.find(key)
  const league = fixture && (await ctx.db.groupLeagues.id.find(fixture.eventId))
  if (!fixture || !league || league.publishedAt === undefined || fixture.bId === undefined || fixture.battleId !== undefined)
    throw new SenderError(NOT_A_FIXTURE)
  const playing = async (userId: string) =>
    (await ctx.db.groupLeaguePlayers.key.find(leaguePlayerKey(league.id, userId)))?.withdrawn === false
  const players = new Set([fixture.aId, fixture.bId])
  if (
    battle.allyIds.length ||
    battle.guestNames.length ||
    battle.opponentIds.length !== 1 ||
    !players.has(battle.userId) ||
    !players.has(battle.opponentIds[0]!) ||
    !(await playing(fixture.aId)) ||
    !(await playing(fixture.bId)) ||
    !battle.initialCommands.some((command) => command.kind === 'set-battle-group' && command.groupId === league.groupId)
  )
    throw new SenderError(NOT_A_FIXTURE)
  return { fixture, league }
}

/** A league's sealed lists as its page reads them: their terms and who has sealed, never the lists themselves. */
export async function leagueGameView(ctx: Context, group: GroupRow, leagueId: string) {
  const host = await leagueGameHost(ctx, group, leagueId)
  if (!host) return null
  const { event } = host
  return {
    token: event.token,
    rosterLimit: event.rosterLimit ?? null,
    pointsBudget: event.pointsBudget ?? null,
    revealedAt: event.revealedAt ?? null,
    sealedIds: (await sealedEventEntriesFor(ctx, event.id)).flatMap((entry) =>
      entry.status === 'accepted' && entry.rosterSnapshot !== undefined ? [entry.userId] : [],
    ),
  }
}

export const leagueRounds = (json: string | undefined) => (json === undefined ? [] : (JSON.parse(json) as (number | null)[]))
export const leagueDeadlines = (league: LeagueRow) => leagueRounds(league.deadlines)

/** A group's league as every reader sees it; a draft's fixtures are drawn from its seed by whoever reads it. */
export async function leagueRecord(ctx: Context, group: GroupRow) {
  const league = await ctx.db.groupLeagues.groupId.find(group.id)
  if (!league) return null
  return {
    game: await leagueGameView(ctx, group, league.id),
    seed: league.seed,
    createdAt: league.createdAt,
    publishedAt: league.publishedAt ?? null,
    deadlines: leagueDeadlines(league),
    clockLimitMinutes: league.clockLimitMinutes ?? null,
    players: (await leaguePlayers(ctx, league.id)).map((row) => ({ userId: row.userId, withdrawn: row.withdrawn })),
    fixtures: await pairingViews(ctx, await roundPairings(ctx, league.id)),
  }
}

export const deleteUserData = procedure({ userId: t.string() }, async (ctx, { userId }) => {
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  for (const row of await ctx.db.battleUsers.userId.filter(userId)) await deleteBattle(ctx, row.battleId)
  for (const row of await ctx.db.tournaments.ownerId.filter(userId)) {
    const host = await eventHost(ctx, row.token)
    if (host) await deleteHost(ctx, host)
  }
  for (const row of await ctx.db.groups.ownerId.filter(userId)) await deleteGroup(ctx, row)
  for (const row of await ctx.db.groupMembers.userId.filter(userId)) {
    await ctx.db.groupMembers.key.delete(row.key)
    await touchGroup(ctx, row.groupId)
  }
  for (const row of await ctx.db.groupLeaguePlayers.userId.filter(userId)) await ctx.db.groupLeaguePlayers.key.delete(row.key)
  for (const row of await ctx.db.tournamentAdmins.userId.filter(userId)) {
    const tournament = await ctx.db.tournaments.id.find(row.tournamentId)
    if (tournament) await touchEventById(ctx, tournament.eventId)
    await ctx.db.tournamentAdmins.key.delete(row.key)
  }
  for (const row of await ctx.db.userOnboardingTasks.userId.filter(userId)) await ctx.db.userOnboardingTasks.key.delete(row.key)
  for (const row of await ctx.db.externalAccounts.userId.filter(userId)) {
    await ctx.db.externalAccounts.key.delete(row.key)
    // A code still in the freed account's bio, shown while this player held it, proves nothing more.
    await bumpRevision(ctx, externalRevisionScope(row.key))
  }
  // Nothing keyed by this player stays to say they ever used a tracker, whether they hold an account there now or not.
  for (const source of IMPORT_SOURCES) await ctx.db.publicRevisions.scope.delete(externalUserRevisionScope(source, userId))
  // Recorded with the rest, so a link that proved an account before this and lands after refuses rather than
  // linking it to nobody and writing the revision back; the deletion itself records it again once its data is gone.
  await ctx.sql
    .insert(deletedUser)
    .values({ id: userId, deletedAt: Number(ctx.now) })
    .onConflictDoNothing()
  await ctx.db.userOnboarding.userId.delete(userId)
  await ctx.db.leaderboardExclusions.key.delete(exclusionKey('player', userId))
  // What a former administrator decided stands, without saying who decided it.
  for (const row of await ctx.db.leaderboardExclusions.excludedBy.filter(userId))
    await ctx.db.leaderboardExclusions.key.update({ ...row, excludedBy: undefined })
  for (const row of await ctx.db.leaderboardReviews.reviewedBy.filter(userId))
    await ctx.db.leaderboardReviews.battleId.update({ ...row, reviewedBy: undefined })
  await ctx.db.pushPreferences.userId.delete(userId)
  for (const row of await ctx.db.notices.userId.filter(userId)) await ctx.db.notices.id.delete(row.id)
  await ctx.db.playerDefaults.userId.delete(userId)
  await ctx.db.rosterFolders.userId.delete(userId)
  await ctx.db.rosterTags.userId.delete(userId)
  for (const row of await ctx.db.listFilterPreferences.userId.filter(userId)) await ctx.db.listFilterPreferences.id.delete(row.id)
  for (const row of await ctx.db.battleChoices.userId.filter(userId)) await ctx.db.battleChoices.key.delete(row.key)
  for (const row of await ctx.db.sealedEventRosterSharing.userId.filter(userId)) await ctx.db.sealedEventRosterSharing.key.delete(row.key)
  await touchPublic(ctx, 'collection')
  for (const row of await ctx.db.pushTokens.userId.filter(userId)) await ctx.db.pushTokens.token.delete(row.token)
  const feed = await ctx.db.calendarFeeds.userId.find(userId)
  if (feed) await ctx.db.calendarFeeds.token.delete(feed.token)
  for (const row of await ctx.db.webPushSubscriptions.userId.filter(userId)) await ctx.db.webPushSubscriptions.endpoint.delete(row.endpoint)
  for (const row of await ctx.db.rosterPointsMarks.userId.filter(userId)) await ctx.db.rosterPointsMarks.rosterId.delete(row.rosterId)
  for (const row of await ctx.db.rosterConversions.userId.filter(userId)) await ctx.db.rosterConversions.rosterId.delete(row.rosterId)
  for (const row of await ctx.db.armySummaries.userId.filter(userId)) await ctx.db.armySummaries.key.delete(row.key)
  await ctx.db.rosterPrices.userId.delete(userId)
  for (const row of await ctx.db.friendships.requesterId.filter(userId)) {
    await touchFriends(ctx, row.requesterId, row.addresseeId)
    await ctx.db.friendships.key.delete(row.key)
  }
  for (const row of await ctx.db.friendships.addresseeId.filter(userId)) {
    await touchFriends(ctx, row.requesterId, row.addresseeId)
    await ctx.db.friendships.key.delete(row.key)
  }
  const invite = await ctx.db.friendInvites.inviterId.find(userId)
  if (invite) {
    await ctx.db.friendInvites.token.delete(invite.token)
    await touchPublic(ctx, 'invites')
  }
  for (const row of await ctx.db.commands.userId.filter(userId)) {
    await ctx.db.commands.key.delete(row.key)
    signalBattle(ctx, row.battleId, 'log')
    await touchBattle(ctx, row.battleId)
    await touchPublic(ctx, 'standings')
  }
  for (const row of await ctx.db.rosterLoans.borrowerId.filter(userId)) await endLoan(ctx, row)
  const ownedRosters = await ctx.db.rosters.userId.filter(userId)
  for (const row of ownedRosters) {
    if (row.visibility !== 'private') await touchPublic(ctx, 'rosters')
    await endLoans(ctx, row.id)
    await deleteRosterPlans(ctx, row.id)
    await ctx.db.rosters.id.delete(row.id)
  }
  if (ownedRosters.length) touchAdmin(ctx)
  const affectedEvents = new Set<string>()
  for (const row of await ctx.db.sealedEventEntries.userId.filter(userId)) {
    affectedEvents.add(row.eventId)
    await ctx.db.sealedEventEntries.key.delete(row.key)
  }
  for (const eventId of affectedEvents) await touchEventById(ctx, eventId)
  for (const row of await ctx.db.collectionPhotos.userId.filter(userId)) await dropCollectionPhoto(ctx, row)
  for (const row of await ctx.db.collectionPhotoLikes.userId.filter(userId)) await setLike(ctx, row.photoId, userId, false, 0n)
  for (const row of await ctx.db.collection.userId.filter(userId)) await ctx.db.collection.key.delete(row.key)
  for (const row of await ctx.db.collectionWishes.userId.filter(userId)) await ctx.db.collectionWishes.key.delete(row.key)
  for (const row of await ctx.db.collectionStock.userId.filter(userId)) await ctx.db.collectionStock.key.delete(row.key)
  for (const row of await ctx.db.favouriteFactions.userId.filter(userId)) await ctx.db.favouriteFactions.key.delete(row.key)
  for (const row of await ctx.db.favouriteDetachments.userId.filter(userId)) await ctx.db.favouriteDetachments.key.delete(row.key)
  for (const row of await ctx.db.favouriteDatasheets.userId.filter(userId)) await ctx.db.favouriteDatasheets.key.delete(row.key)
  for (const row of await ctx.db.savedLists.userId.filter(userId)) await ctx.db.savedLists.key.delete(row.key)
  await ctx.db.deploymentPlans.userId.delete(userId)
  for (const row of await ctx.db.unitLoadouts.userId.filter(userId)) await ctx.db.unitLoadouts.id.delete(row.id)
  for (const row of await ctx.db.recentMatchups.userId.filter(userId)) await ctx.db.recentMatchups.key.delete(row.key)
  for (const row of await ctx.db.abilityReminders.userId.filter(userId)) await ctx.db.abilityReminders.key.delete(row.key)
  if (await ctx.db.practiceOpponents.userId.delete(userId)) {
    await practiceChanged(ctx, userId)
    await touchPublic(ctx, 'opponents')
    touchAdmin(ctx)
  }
  for (const row of await ctx.db.syncReceipts.owner.filter(userId)) await ctx.db.syncReceipts.id.delete(row.id)
  for (const row of await ctx.db.rosterSync.userId.filter(userId)) await ctx.db.rosterSync.id.delete(row.id)
  for (const row of await ctx.db.earnedAchievements.userId.filter(userId)) await ctx.db.earnedAchievements.key.delete(row.key)
  await ctx.db.achievementChecks.userId.delete(userId)
})

/** What an offline command carries so its retry lands once; the stored body keeps it under `$sync`. */
export const battleSyncSchema = z.object({
  operationId: z.uuid(),
  fingerprint: z.string().length(64),
  at: z.number().int().nonnegative(),
  reportApplied: z.boolean().optional(),
})
export type BattleSync = z.infer<typeof battleSyncSchema>
