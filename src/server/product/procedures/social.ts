import {
  FROZEN_ARMY_BYTES,
  FROZEN_BATTLE_BYTES,
  frozenCombatBytes,
  loggedFrozenBytes,
  withinBattleFreeze,
} from '../../../shared/frozenCombatBudget'
import { z } from 'zod'
import { pointsBudgetError, customPointsBudget, applyEntry, validate, type Command } from '../../../core/battle'
import { ROSTER_SOURCES, ROSTER_VISIBILITIES } from '../../../core/savedRoster'
import { migrateStoredRoster } from '../../../core/savedRosterMigrations'
import { currentRosterIds } from '../../../core/retiredCatalogueIds'
import type { RosterPick } from '../../../core/roster'
import { scoringMoment } from '../../../core/scoringDraft'
import { commandSchema, frozenArmyRulesSchema, frozenCombatSchema, type FrozenCombat } from '../../../core/commands'
import { FIXTURE_GROUP_LOCKED } from '../../../core/group'
import { swissResultLocked } from '../../../core/swiss'
import { isGuestSeat } from '../../../core/newBattle'
import { externalPlayerKey, IMPORT_SOURCES, type ImportSource } from '../../../core/importSources'
import { guestClaimRefusal, guestSessionCurrent } from '../../../core/guestSession'
import { PROFILE_NAME_MAX_LENGTH } from '../../../core/profileName'
import { SenderError, t, type Context, type RowOf, procedure, readProcedure } from '../runtime'
import { sameLoggedCommand } from '../../../core/offlineBattle'
import { connectedOperationFingerprint, queuedOperation } from '../../connectedOperation'
import type * as schema from '../../../db/schema'
import { battleCombatFreezes, battleDrafts, battleUsers, rosters } from '../../../db/schema'
import { deletedUser, user } from '../../../db/authSchema'
import { and, asc, eq, gt, isNull, ne, sql } from 'drizzle-orm'
import {
  dropBattleSummaries,
  signalBattle,
  acceptFriendInviteIn,
  acceptFriendIn,
  battleGroupIds,
  battleState,
  battleSyncSchema,
  bumpRevision,
  cancelFriendInviteIn,
  decodePayload,
  deleteBattle,
  dropScoringDrafts,
  externalRevisionScope,
  externalUserRevisionScope,
  GROUP_MEMBERS_ONLY,
  movesFixture,
  hasScoringDrafts,
  idInput,
  indexGroupBattle,
  leagueDeadlines,
  MAX_ID_LENGTH,
  practiceChanged,
  rejectFriendIn,
  removeBattleIn,
  removeFriendIn,
  replaceFriendInviteIn,
  requestFriendIn,
  settleDraft,
  swissTable,
  SWISS_RESULT_LOCKED,
  touchAdmin,
  touchBattle,
  touchProduct,
  touchPublic,
  updateOnboardingIn,
  validId,
  type BattleSync,
  type StoredRoster,
} from '.'

export const removeBattle = procedure({ battleId: t.string(), userId: t.string() }, (tx, input) =>
  removeBattleIn(tx, [input.battleId, input.userId]),
)

export const deleteBattleForOperator = procedure({ battleId: t.string() }, async (tx, { battleId }) => {
  if (!(await tx.db.battles.id.find(battleId))) return false
  await deleteBattle(tx, battleId)
  return true
})

/** What a battle's freeze cache holds of stored frozen armies, serialized as the log's are counted, less the row keyed `except`. */
async function cachedFrozenBytes(ctx: Context, battleId: string, except?: string) {
  const encoder = new TextEncoder()
  let total = 0
  for (const row of await ctx.db.battleCombatFreezes.battleId.filter(battleId))
    if (row.key !== except && row.status === 'stored' && row.body) total += encoder.encode(row.body).length
  return total
}

/**
 * Marks a fielding command the append stored without a freeze for the background freeze (`battle_combat_freezes`, as
 * `pending`), in the transaction that appends it, so the sweep finds it by its status alone. True when it marked one. An
 * army with no units, as one fielded from its faction alone, has nothing to freeze.
 */
export async function markFreezePending(ctx: Context, battleId: string, seq: number, command: Command) {
  if (command.kind !== 'attach-roster' || !command.roster.built?.units.length || command.roster.frozenCombat) return false
  await ctx.db.battleCombatFreezes.insert({ key: JSON.stringify([battleId, seq]), battleId, rosterSeq: seq, status: 'pending' })
  return true
}

/**
 * Stores what the simulator reads of an army its fielding command holds no freeze of, for the server's background freeze
 * alone (`combatFreezeQueue`). It writes only to a `pending` row, so a command's own freeze, which never takes one, always
 * wins, and only within an army's budget and the battle's, counting what the log and the cache already hold; past either,
 * the row is refused for good.
 */
export const storeCombatFreeze = procedure({ battleId: t.string(), rosterSeq: t.u32(), body: t.string() }, async (tx, input) => {
  if (input.body.length > 1_000_000) throw new SenderError('Frozen army is too large')
  const frozen = decodePayload(frozenCombatSchema, input.body, 'Invalid frozen army')
  const key = JSON.stringify([input.battleId, input.rosterSeq])
  const row = await tx.db.battleCombatFreezes.key.find(key)
  if (row?.status !== 'pending') return 'skipped'
  const { log } = await battleState(tx, input.battleId)
  if (!(await withinFreezeBudgets(tx, input.battleId, key, log, frozen))) {
    await tx.db.battleCombatFreezes.key.update({ ...row, status: 'refused' })
    return 'over-budget'
  }
  await tx.db.battleCombatFreezes.key.update({ ...row, status: 'stored', body: JSON.stringify(frozen) })
  return 'stored'
})

/** Whether `frozen` fits an army's budget and the battle's, counting what its log and its freeze cache, less `key`'s row, hold. */
async function withinFreezeBudgets(
  tx: Context,
  battleId: string,
  key: string,
  log: Parameters<typeof loggedFrozenBytes>[0],
  frozen: FrozenCombat,
) {
  const bytes = frozenCombatBytes(frozen)
  const held = loggedFrozenBytes(log) + (await cachedFrozenBytes(tx, battleId, key))
  return bytes <= FROZEN_ARMY_BYTES && held + bytes <= FROZEN_BATTLE_BYTES
}

/**
 * Stores what the simulator reads today of an army its fielding command holds no freeze of, where the freeze cache has no
 * row for it or refused it, for `scripts/backfillCombatFreezes.ts` alone: armies fielded before battles froze, or whose
 * background freeze gave up. Unlike the background freeze it freezes today's catalogue, the one such an army reads now,
 * which the script checks reads alike first. It writes nothing past either budget, and leaves a `pending` row to the
 * background freeze and a `stored` one as it is. It adds no command, so nothing folds otherwise.
 */
export const backfillCombatFreeze = procedure({ battleId: t.string(), rosterSeq: t.u32(), body: t.string() }, async (tx, input) => {
  if (input.body.length > 1_000_000) throw new SenderError('Frozen army is too large')
  const frozen = decodePayload(frozenCombatSchema, input.body, 'Invalid frozen army')
  const key = JSON.stringify([input.battleId, input.rosterSeq])
  const row = await tx.db.battleCombatFreezes.key.find(key)
  if (row && row.status !== 'refused') return 'skipped'
  const { log } = await battleState(tx, input.battleId)
  const command = log.find((entry) => entry.seq === input.rosterSeq)?.command
  if (command?.kind !== 'attach-roster' || !command.roster.built || command.roster.frozenCombat) return 'skipped'
  if (!(await withinFreezeBudgets(tx, input.battleId, key, log, frozen))) return 'over-budget'
  const body = JSON.stringify(frozen)
  if (row) await tx.db.battleCombatFreezes.key.update({ ...row, status: 'stored', body })
  else await tx.db.battleCombatFreezes.insert({ key, battleId: input.battleId, rosterSeq: input.rosterSeq, status: 'stored', body })
  return 'stored'
})

/** Refuses a `pending` freeze for good, for a list the background freeze can't freeze (`freezeFieldedLater`). */
export const refuseCombatFreeze = procedure({ battleId: t.string(), rosterSeq: t.u32() }, async (tx, { battleId, rosterSeq }) => {
  const row = await tx.db.battleCombatFreezes.key.find(JSON.stringify([battleId, rosterSeq]))
  if (row?.status === 'pending') await tx.db.battleCombatFreezes.key.update({ ...row, status: 'refused' })
})

/** The freeze cache's row for an army, its status and, once stored, its freeze serialized; null for an army with none. */
export const combatFreeze = readProcedure({ battleId: t.string(), rosterSeq: t.u32() }, async (tx, { battleId, rosterSeq }) => {
  const row = await tx.db.battleCombatFreezes.key.find(JSON.stringify([battleId, rosterSeq]))
  return row ? { status: row.status, body: row.status === 'stored' ? (row.body ?? null) : null } : null
})

/** How long a worker puts off a freeze whose fielded catalogue it doesn't serve before refusing it for good. */
const FREEZE_DEFERRAL_MS = 24 * 60 * 60 * 1000

/**
 * Puts off a `pending` freeze a worker can't do on the catalogue it serves, as one on another revision during a rolling
 * deploy, or one a refresh replaced mid-freeze, could: counts the attempt and, once the first was a day ago, refuses it
 * for good. `refused` when it did, `deferred` when the row stays pending, `skipped` for a row that isn't pending.
 */
export const deferCombatFreeze = procedure(
  { battleId: t.string(), rosterSeq: t.u32(), now: t.u64() },
  async (tx, { battleId, rosterSeq, now }) => {
    const row = await tx.db.battleCombatFreezes.key.find(JSON.stringify([battleId, rosterSeq]))
    if (row?.status !== 'pending') return 'skipped'
    const deferredSince = row.deferredSince ?? Number(now)
    const refused = Number(now) - deferredSince >= FREEZE_DEFERRAL_MS
    await tx.db.battleCombatFreezes.key.update({
      ...row,
      attempts: row.attempts + 1,
      deferredSince,
      ...(refused ? { status: 'refused' as const } : {}),
    })
    return refused ? 'refused' : 'deferred'
  },
)

/**
 * The `pending` freezes after the key `after` in key order, at most `limit` of them, or one battle's: the sweep's next page,
 * filtered, ordered and cut in the database over the `(status, key)` index, so a refused or stored row is never read again.
 */
export const pendingCombatFreezes = readProcedure(
  { after: t.string(), limit: t.u32(), battleId: t.string() },
  async (tx, { after, limit, battleId }) =>
    await tx.sql
      .select({ key: battleCombatFreezes.key, battleId: battleCombatFreezes.battleId, rosterSeq: battleCombatFreezes.rosterSeq })
      .from(battleCombatFreezes)
      .where(
        and(
          eq(battleCombatFreezes.status, 'pending'),
          battleId ? eq(battleCombatFreezes.battleId, battleId) : gt(battleCombatFreezes.key, after),
        ),
      )
      .orderBy(asc(battleCombatFreezes.key))
      .limit(Math.min(limit, 500)),
)

export const submitBattle = procedure(
  { battleId: t.string(), userId: t.string(), expectedSeq: t.u32(), body: t.string(), now: t.u64(), externalRefusal: t.string() },
  async (tx, input) => {
    if (input.body.length > 1_000_000) throw new SenderError('Battle command is too large')
    const raw = decodePayload(z.looseObject({ $sync: battleSyncSchema.optional() }), input.body, 'Invalid battle command')
    const sync = raw.$sync
    const parsed = commandSchema.safeParse(raw)
    if (!parsed.success) throw new SenderError('Invalid battle command')
    const { seats, log, state } = await battleState(tx, input.battleId)
    const appliedReport = sync?.reportApplied ? { applied: false } : {}
    if (sync) {
      const previous = log.find((entry) => entry.operationId === sync.operationId)
      if (previous) {
        const stored = (await tx.db.commands.key.find(JSON.stringify([input.battleId, previous.seq])))!
        const metadata = (JSON.parse(stored.body) as { $sync: BattleSync }).$sync
        const replayed = metadata.fingerprint === sync.fingerprint
        // A connected command the device queued again after losing its answer replays under its own fingerprint, so it
        // matches the connected one by the sequence it was sent at and its kind.
        const connected = metadata.fingerprint === connectedOperationFingerprint(input.expectedSeq, parsed.data.kind)
        // Both read through this server's schema, so a retry a rolled-back server fingerprints without an optional field
        // the newer one stored, as `claim`, is still the command the log holds. Stored fingerprints keep their old hashes.
        const same = sameLoggedCommand(previous.command, parsed.data)
        if (previous.by !== input.userId || !(replayed || connected || same))
          throw new SenderError('Operation ID reused for a different action')
        // The device resolves its copy itself, so it is the command the log holds only when both came out alike, beside
        // what the service froze into a list it fielded. Cards it drew on its own differ from the ones the service drew,
        // and that replay goes stale below for the player's review.
        if (replayed || same) return { result: { outcome: 'appended', seq: previous.seq }, log, ...appliedReport }
      }
    }
    if (input.expectedSeq !== state.seq) return { result: { outcome: 'stale', seq: state.seq }, log, ...appliedReport }
    // Only reopening a finished result, directly or by undoing its end, depends on who runs a Swiss table.
    const swiss =
      parsed.data.kind === 'report-result' ||
      (state.status === 'finished' && (parsed.data.kind === 'reopen-battle' || parsed.data.kind === 'undo'))
        ? await swissTable(tx, input.battleId)
        : null
    const isOrganizer = Boolean(swiss?.organizerIds.includes(input.userId))
    const refusal =
      // A pick past its rule's limits is refused live, and accepted from a device's queue, which refused it before queuing.
      validate(state, input.userId, parsed.data, isOrganizer, queuedOperation(sync, input.expectedSeq, parsed.data.kind)) ??
      ((await movesFixture(tx, input.battleId, state, parsed.data)) ? FIXTURE_GROUP_LOCKED : null) ??
      (parsed.data.kind === 'set-battle-group' && parsed.data.groupId && !(await battleGroupIds(tx, seats)).includes(parsed.data.groupId)
        ? GROUP_MEMBERS_ONLY
        : null) ??
      (swiss && swissResultLocked({ ...swiss, isOrganizer }) ? SWISS_RESULT_LOCKED : null)
    if (refusal) return { result: { outcome: 'refused', reason: refusal }, log, ...appliedReport }
    if (input.externalRefusal) {
      if (input.externalRefusal.length > 1_000) throw new SenderError('Invalid battle refusal')
      return { result: { outcome: 'refused', reason: input.externalRefusal }, log, ...appliedReport }
    }
    // A list's freeze is weighed against every freeze the log and the battle's freeze cache already hold here, where the
    // sequence is settled.
    const appended =
      parsed.data.kind === 'attach-roster' && parsed.data.roster.frozenCombat
        ? {
            ...parsed.data,
            roster: withinBattleFreeze(parsed.data.roster, loggedFrozenBytes(log) + (await cachedFrozenBytes(tx, input.battleId))),
          }
        : parsed.data
    const seq = state.seq + 1
    const at = sync ? BigInt(Math.max(log.at(-1)?.at ?? 0, Math.min(sync.at, safeNumber(input.now)))) : input.now
    await tx.db.commands.insert({
      key: JSON.stringify([input.battleId, seq]),
      battleId: input.battleId,
      seq,
      userId: input.userId,
      at,
      body: JSON.stringify({ ...appended, ...(sync ? { $sync: sync } : {}) }),
    })
    // A fielded list stored without a freeze, refused at fielding or past the battle's budget, freezes off the click.
    const freezePending = await markFreezePending(tx, input.battleId, seq, appended)
    signalBattle(tx, input.battleId, 'log', seq)
    for (const seat of seats) await touchProduct(tx, seat.id, 'battles')
    await touchBattle(tx, input.battleId)
    // A result can change only on a finished battle or one this command finishes; an undo is not refolded here, so it always counts.
    const wasFinished = state.status === 'finished'
    // Reopening, or any other command on a finished battle, unfinishes the summaries stored for it.
    if (wasFinished) await dropBattleSummaries(tx, input.battleId)
    if (!wasFinished && parsed.data.kind !== 'undo') applyEntry(state, { seq, by: input.userId, at: safeNumber(at), command: appended })
    if (wasFinished || parsed.data.kind === 'undo' || state.status === 'finished') await touchPublic(tx, 'standings')
    if (parsed.data.kind === 'set-battle-group' || parsed.data.kind === 'undo') await indexGroupBattle(tx, input.battleId)
    if (await hasScoringDrafts(tx, input.battleId)) {
      const folded = wasFinished || parsed.data.kind === 'undo' ? (await battleState(tx, input.battleId)).state : state
      // Scoring that lands, even at the same moment, answers the prompt the drafts were for; a missed score recorded
      // for an earlier moment does not.
      const command = parsed.data
      const answered =
        command.kind === 'acknowledge-scoring' ||
        command.kind === 'settle-opponent-turn' ||
        (command.kind === 'score-settlement' && !command.missed)
      await dropScoringDrafts(tx, input.battleId, answered ? null : scoringMoment(folded))
    }
    const listed = await settleDraft(tx, input.battleId)
    return {
      result: { outcome: 'appended', seq },
      ...(listed ? { listed: true } : {}),
      ...(freezePending ? { freezePending: true } : {}),
      ...(sync?.reportApplied ? { applied: true } : {}),
      log: [
        ...log,
        {
          seq,
          by: input.userId,
          at: safeNumber(at),
          command: appended,
          ...(sync ? { operationId: sync.operationId } : {}),
        },
      ],
    }
  },
)

export async function guestSeatIn(ctx: Context, battleId: string, seatId: string) {
  const seat = await ctx.db.battleUsers.key.find(JSON.stringify([battleId, seatId]))
  if (seat?.guestName === undefined) throw new SenderError('Invalid guest seat')
  return seat
}

/** The link a host shares for a guest seat, made the first time it is asked for and kept until the host replaces it. */
export const guestInvite = procedure({ battleId: t.string(), seatId: t.string(), invite: t.string() }, async (tx, input) => {
  await guestSeatIn(tx, input.battleId, input.seatId)
  const current = await tx.db.guestSeats.seatId.find(input.seatId)
  if (current) return current.invite
  if (!validId(input.invite)) throw new SenderError('Invalid invite')
  await tx.db.guestSeats.insert({
    seatId: input.seatId,
    battleId: input.battleId,
    invite: input.invite,
    deviceHash: undefined,
    joinedAt: undefined,
  })
  return input.invite
})

/** A new link that retires the old one and any device that joined through it, so the table plays the seat again. */
export const replaceGuestInvite = procedure({ battleId: t.string(), seatId: t.string(), invite: t.string() }, async (tx, input) => {
  await guestSeatIn(tx, input.battleId, input.seatId)
  if (!validId(input.invite)) throw new SenderError('Invalid invite')
  await tx.db.guestSeats.seatId.delete(input.seatId)
  await tx.db.guestSeats.insert({
    seatId: input.seatId,
    battleId: input.battleId,
    invite: input.invite,
    deviceHash: undefined,
    joinedAt: undefined,
  })
  await touchBattleSeats(tx, input.battleId)
  return input.invite
})

export const guestSeatByInvite = readProcedure({ invite: t.string() }, async (tx, { invite }) => {
  const row = await tx.db.guestSeats.invite.find(invite)
  const battle = row && (await tx.db.battles.id.find(row.battleId))
  if (!row || !battle) return null
  const seats = await tx.db.battleUsers.battleId.filter(row.battleId)
  return {
    battleId: battle.id,
    token: battle.token,
    seatId: row.seatId,
    guestName: seats.find((seat) => seat.userId === row.seatId)?.guestName ?? '',
    hostId: seats.find((seat) => seat.side === 0 && seat.guestName === undefined)?.userId ?? null,
    joined: row.deviceHash !== undefined,
  }
})

/** The first device to open a link takes the seat; a second device finds it taken until the host shares a new link. */
export const joinGuestSeat = procedure({ invite: t.string(), deviceHash: t.string(), now: t.u64() }, async (tx, input) => {
  if (!/^[0-9a-f]{64}$/.test(input.deviceHash)) throw new SenderError('Invalid guest device')
  const row = await tx.db.guestSeats.invite.find(input.invite)
  const battle = row && (await tx.db.battles.id.find(row.battleId))
  if (!row || !battle) return 'missing'
  if (row.deviceHash !== undefined) return 'taken'
  await tx.db.guestSeats.seatId.update({ ...row, deviceHash: input.deviceHash, joinedAt: input.now })
  await touchBattleSeats(tx, row.battleId)
  return { battleId: battle.id, token: battle.token, seatId: row.seatId }
})

export const guestDevice = readProcedure({ seatId: t.string() }, async (tx, { seatId }) => {
  const row = await tx.db.guestSeats.seatId.find(seatId)
  const battle = row && (await tx.db.battles.id.find(row.battleId))
  if (!row?.deviceHash || row.joinedAt === undefined || !battle) return null
  return { battleId: battle.id, token: battle.token, deviceHash: row.deviceHash, joinedAt: safeNumber(row.joinedAt) }
})

/**
 * Seats the account the guest signed up with in a finished battle's guest seat. The log keeps the seat it was written
 * with and `battleData` reads it as the account, so the battle folds as one between accounts. The device must still
 * hold the seat, so only the guest can claim it.
 */
export const claimGuestSeat = procedure(
  { battleId: t.string(), seatId: t.string(), userId: t.string(), deviceHash: t.string(), now: t.u64() },
  async (tx, input) => {
    if (!validId(input.userId) || isGuestSeat(input.userId)) throw new SenderError('Invalid user ID')
    const seat = await guestSeatIn(tx, input.battleId, input.seatId)
    const device = await tx.db.guestSeats.seatId.find(input.seatId)
    if (
      !device?.deviceHash ||
      device.deviceHash !== input.deviceHash ||
      device.joinedAt === undefined ||
      !guestSessionCurrent(safeNumber(device.joinedAt), safeNumber(input.now))
    )
      return 'this device is not playing that seat'
    const { seats, state } = await battleState(tx, input.battleId)
    const refusal = guestClaimRefusal(
      state,
      seats.map((one) => one.id),
      input.userId,
    )
    if (refusal) return refusal
    await claimSeat(tx, seat, input.userId, seats)
    return 'claimed'
  },
)

/** Puts an account on a guest seat for good: the log keeps the seat, which every read names as the account. */
export async function claimSeat(ctx: Context, seat: RowOf<typeof schema.battleUsers>, userId: string, seats: readonly { id: string }[]) {
  await ctx.db.battleUsers.key.delete(seat.key)
  await dropBattleSummaries(ctx, seat.battleId, seat.userId)
  await ctx.db.battleUsers.insert({
    ...seat,
    key: JSON.stringify([seat.battleId, userId]),
    userId,
    guestName: undefined,
    claimedSeat: seat.userId,
  })
  await ctx.db.guestSeats.seatId.delete(seat.userId)
  for (const one of [...seats.map((other) => other.id), userId]) await touchProduct(ctx, one, 'battles', 'onboarding')
  await touchBattle(ctx, seat.battleId)
  await touchPublic(ctx, 'standings')
  touchAdmin(ctx)
}

export async function touchBattleSeats(ctx: Context, battleId: string) {
  for (const seat of await ctx.db.battleUsers.battleId.filter(battleId)) await touchProduct(ctx, seat.userId, 'battles')
}

export function friendshipKey(requesterId: string, addresseeId: string) {
  if (
    !validId(requesterId) ||
    !validId(addresseeId) ||
    requesterId === addresseeId ||
    isGuestSeat(addresseeId) ||
    isGuestSeat(requesterId)
  ) {
    throw new SenderError('Invalid friendship')
  }
  return JSON.stringify([requesterId, addresseeId])
}

export async function acceptedFriendIds(ctx: Context, userId: string) {
  const ids = new Set<string>()
  for (const row of await ctx.db.friendships.requesterId.filter(userId)) if (row.acceptedAt !== undefined) ids.add(row.addresseeId)
  for (const row of await ctx.db.friendships.addresseeId.filter(userId)) if (row.acceptedAt !== undefined) ids.add(row.requesterId)
  return ids
}

export async function friendshipBetween(ctx: Context, leftId: string, rightId: string) {
  return (
    (await ctx.db.friendships.key.find(friendshipKey(leftId, rightId))) ??
    (await ctx.db.friendships.key.find(friendshipKey(rightId, leftId)))
  )
}

export const friendshipsByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  const rows = [...(await tx.db.friendships.requesterId.filter(userId)), ...(await tx.db.friendships.addresseeId.filter(userId))]
  if (rows.length > 1_000) throw new SenderError('Too many friendships')
  return rows.map(({ requesterId, addresseeId, acceptedAt }) => ({ requesterId, addresseeId, acceptedAt: acceptedAt ?? null }))
})

export const productStats = readProcedure({ userIds: t.array(t.string()) }, async (tx, { userIds }) => {
  if (userIds.length > 100 || userIds.some((id) => !validId(id))) throw new SenderError('Invalid product stats query')
  const stats = []
  for (const userId of new Set(userIds)) {
    let battleCount = 0
    for (const seat of await tx.db.battleUsers.userId.filter(userId))
      if (!(await tx.db.battleDrafts.battleId.find(seat.battleId))) battleCount++
    stats.push({
      userId,
      rosterCount: (await tx.db.rosters.userId.filter(userId)).length,
      battleCount,
      tournamentCount: (await tx.db.tournaments.ownerId.filter(userId)).length,
      friendCount: [
        ...(await tx.db.friendships.requesterId.filter(userId)),
        ...(await tx.db.friendships.addresseeId.filter(userId)),
      ].filter((row) => row.acceptedAt !== undefined).length,
      practiceOpponent: Boolean(await tx.db.practiceOpponents.userId.find(userId)),
    })
  }
  return stats
})

export const PRACTICE_OPPONENTS_MAX = 100

export const externalPlayer = { source: z.enum(IMPORT_SOURCES), playerId: idInput }
export const claimImportedInput = z.strictObject({ ...externalPlayer, sourceId: idInput, userId: idInput })
export const linkExternalInput = z.strictObject({
  ...externalPlayer,
  userId: idInput,
  name: z.string().trim().min(1).max(PROFILE_NAME_MAX_LENGTH),
  /**
   * The link state `externalAccountLinkState` read when the player was shown the code they proved
   * the account with. Given, the link goes ahead only while all of it still holds.
   */
  expectedLink: z
    .strictObject({
      revision: z.string().regex(/^\d+$/).max(20),
      owner: z.string().nullable(),
      userPlayerId: z.string().nullable(),
      userRevision: z.string().regex(/^\d+$/).max(20),
    })
    .optional(),
})

/** Why a link refuses once the account or the player's own link changed since the code that proves it was shown. */
export const EXTERNAL_LINK_CHANGED = 'External account link changed; prove ownership again.'

/** The account that holds a player on another tracker, or null when nobody linked it. */
async function externalOwner(ctx: Context, source: ImportSource, playerId: string) {
  return (await ctx.db.externalAccounts.key.find(externalPlayerKey(source, playerId)))?.userId ?? null
}

/**
 * Seats an account in every copied battle its player sat in as a guest. A seat it cannot take is
 * left as it is: a battle it already sits in, or one still being played. Returns the battles it took a seat in.
 */
export async function seatExternalPlayer(ctx: Context, player: string, userId: string, battleId?: string) {
  const seated: string[] = []
  for (const row of await ctx.db.importedSeats.player.filter(player)) {
    if (battleId !== undefined && row.battleId !== battleId) continue
    const [, seatId] = JSON.parse(row.key) as [string, string]
    const seat = await ctx.db.battleUsers.key.find(JSON.stringify([row.battleId, seatId]))
    if (seat?.guestName === undefined) continue
    const { seats, state } = await battleState(ctx, row.battleId)
    if (
      guestClaimRefusal(
        state,
        seats.map((one) => one.id),
        userId,
      )
    )
      continue
    await claimSeat(ctx, seat, userId, seats)
    seated.push(row.battleId)
  }
  return seated
}

/**
 * Seats an account in a battle another of its players already copied, on the seat its source
 * player sat in: `absent` when nobody has copied it, `seated` when the account already sits there,
 * `unavailable` when that seat is taken, and `claimed` once the account sits there.
 */
export const claimImportedBattle = procedure({ payload: t.string() }, (tx, { payload }) =>
  claimImportedIn(tx, decodePayload(claimImportedInput, payload, 'Invalid imported battle')),
)

/** `claimImportedBattle` inside a transaction already open, which `importBattle` shares. */
export async function claimImportedIn(ctx: Context, input: z.infer<typeof claimImportedInput>) {
  if (isGuestSeat(input.userId)) throw new SenderError('Invalid user ID')
  // Only whoever holds the source account now takes its seats, read in the same transaction as the seat.
  if ((await externalOwner(ctx, input.source, input.playerId)) !== input.userId) throw new SenderError('Invalid imported battle')
  const row = await ctx.db.battleImports.key.find(JSON.stringify([input.source, input.sourceId]))
  if (!row) return 'absent'
  if (await ctx.db.battleUsers.key.find(JSON.stringify([row.battleId, input.userId]))) return 'seated'
  const seated = await seatExternalPlayer(ctx, externalPlayerKey(input.source, input.playerId), input.userId, row.battleId)
  return seated.length ? 'claimed' : 'unavailable'
}

/**
 * Records that an account on another tracker is this player's, once they proved it, and seats them
 * in every battle already copied from it where they sat as a guest. A later proof moves the
 * account to whoever gave it; battles the earlier owner was already seated in stay theirs. A
 * player links one Best Coast Pairings account, so proving another replaces the one linked before.
 * Returns the ids on the tracker of the battles it seated them in, so an import that links the
 * account can tell those from battles already theirs.
 */
export const linkExternalAccount = procedure({ payload: t.string() }, async (tx, { payload }) => {
  const input = decodePayload(linkExternalInput, payload, 'Invalid external account')
  if (isGuestSeat(input.userId)) throw new SenderError('Invalid user ID')
  // An account deleted, or whose data deletion has begun, links nothing: a run that proved the
  // account before then would otherwise leave a link and a revision behind for nobody. Deleting the
  // data records the deletion in its own transaction, so a link racing it conflicts and reads it on retry.
  const [account] = await tx.sql.select({ id: user.id }).from(user).where(eq(user.id, input.userId)).limit(1)
  const [deleted] = await tx.sql.select({ id: deletedUser.id }).from(deletedUser).where(eq(deletedUser.id, input.userId)).limit(1)
  if (!account || deleted) throw new SenderError('Invalid user ID')
  const key = externalPlayerKey(input.source, input.playerId)
  // A proof shown before the account or this player's own link changed since, say on a replica
  // draining in a deploy, never moves it. The account's revision refuses an account that went and
  // came back; its holder, one a replica that never bumps the revision unlinked; the player's own
  // account, one they linked in place of it elsewhere meanwhile, which this link would otherwise
  // drop; and the player's own revision, one they switched away from and back to since.
  if (input.expectedLink !== undefined) {
    const current = await externalLinkState(tx, input.source, input.playerId, input.userId)
    if (
      current.revision !== input.expectedLink.revision ||
      current.owner !== input.expectedLink.owner ||
      current.userPlayerId !== input.expectedLink.userPlayerId ||
      current.userRevision !== input.expectedLink.userRevision
    )
      throw new SenderError(EXTERNAL_LINK_CHANGED)
  }
  // A player links one BCP account; BattleBase keeps each account it was given, for switching between them.
  if (input.source === 'bcp')
    for (const row of await tx.db.externalAccounts.userId.filter(input.userId))
      if (row.key !== key && (JSON.parse(row.key) as [string, string])[0] === input.source) {
        await tx.db.externalAccounts.key.delete(row.key)
        await bumpRevision(tx, externalRevisionScope(row.key))
      }
  // Whoever held the account before loses it, so a proof they were shown since counts no more either.
  const previousOwner = await externalOwner(tx, input.source, input.playerId)
  if (previousOwner !== null && previousOwner !== input.userId)
    await bumpRevision(tx, externalUserRevisionScope(input.source, previousOwner))
  await tx.db.externalAccounts.key.delete(key)
  await tx.db.externalAccounts.insert({ key, userId: input.userId, name: input.name })
  await bumpRevision(tx, externalRevisionScope(key))
  await bumpRevision(tx, externalUserRevisionScope(input.source, input.userId))
  const sourceIds: string[] = []
  for (const battleId of await seatExternalPlayer(tx, key, input.userId)) {
    const copied = await tx.db.battleImports.battleId.find(battleId)
    if (copied) sourceIds.push((JSON.parse(copied.key) as [string, string])[1])
  }
  return sourceIds
})

/** How many times the account under `key` was linked or unlinked, as a non-negative integer string. */
async function externalRevision(ctx: Context, key: string) {
  return ((await ctx.db.publicRevisions.scope.find(externalRevisionScope(key)))?.revision ?? 0n).toString()
}

/** How many times the account `userId` holds on `source` changed, as a non-negative integer string. */
async function externalUserRevision(ctx: Context, source: ImportSource, userId: string) {
  return ((await ctx.db.publicRevisions.scope.find(externalUserRevisionScope(source, userId)))?.revision ?? 0n).toString()
}

/**
 * What a link of `playerId` by `userId` checks still holds: how many times the account was linked
 * or unlinked, who holds it, which account on the same tracker `userId` holds, each null for none,
 * and how many times that changed.
 */
async function externalLinkState(ctx: Context, source: ImportSource, playerId: string, userId: string) {
  const key = externalPlayerKey(source, playerId)
  const own = (await ctx.db.externalAccounts.userId.filter(userId))
    .map((row) => JSON.parse(row.key) as [string, string])
    .filter(([rowSource]) => rowSource === source)
    .map(([, rowPlayerId]) => rowPlayerId)
    .toSorted()
  return {
    revision: await externalRevision(ctx, key),
    owner: await externalOwner(ctx, source, playerId),
    userPlayerId: own[0] ?? null,
    userRevision: await externalUserRevision(ctx, source, userId),
  }
}

/** `externalLinkState`, read when a player is shown the code that proves an account on another tracker. */
export const externalAccountLinkState = readProcedure(
  { source: t.string(), playerId: t.string(), userId: t.string() },
  (tx, { source, playerId, userId }) => {
    const input = z.object({ ...externalPlayer, userId: idInput }).safeParse({ source, playerId, userId })
    if (!input.success) throw new SenderError('Invalid external account')
    return externalLinkState(tx, input.data.source, input.data.playerId, input.data.userId)
  },
)

/** The accounts on other trackers a player proved are theirs. */
export const externalAccountsByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) =>
  (await tx.db.externalAccounts.userId.filter(userId)).map((row) => {
    const [source, playerId] = JSON.parse(row.key) as [string, string]
    return { source, playerId, name: row.name }
  }),
)

export const practiceOpponentIds = readProcedure({}, async (tx, _input) => {
  const ids = (await tx.db.practiceOpponents.iter()).map((row) => row.userId)
  if (ids.length > PRACTICE_OPPONENTS_MAX) throw new SenderError('Too many practice opponents')
  return ids.sort()
})

export const registerPracticeOpponent = procedure({ userId: t.string() }, async (ctx, { userId }) => {
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  if (await ctx.db.practiceOpponents.userId.find(userId)) return
  if ((await ctx.db.practiceOpponents.iter()).length >= PRACTICE_OPPONENTS_MAX) throw new SenderError('Too many practice opponents')
  await ctx.db.practiceOpponents.insert({ userId })
  await practiceChanged(ctx, userId)
  await touchPublic(ctx, 'opponents')
  touchAdmin(ctx)
})

export const requestFriend = procedure({ requesterId: t.string(), addresseeId: t.string(), now: t.u64() }, (tx, input) =>
  requestFriendIn(tx, [input.requesterId, input.addresseeId, input.now]),
)

export const acceptFriend = procedure({ requesterId: t.string(), addresseeId: t.string(), now: t.u64() }, (tx, input) =>
  acceptFriendIn(tx, [input.requesterId, input.addresseeId, input.now]),
)

export const rejectFriend = procedure({ requesterId: t.string(), addresseeId: t.string() }, (tx, input) =>
  rejectFriendIn(tx, [input.requesterId, input.addresseeId]),
)

export const removeFriend = procedure({ leftId: t.string(), rightId: t.string() }, (tx, input) =>
  removeFriendIn(tx, [input.leftId, input.rightId]),
)

export const friendInviteByInviter = readProcedure({ inviterId: t.string() }, async (tx, { inviterId }) => {
  return (await tx.db.friendInvites.inviterId.find(inviterId))?.token
})

export const friendInviteByToken = readProcedure({ token: t.string() }, async (tx, { token }) => {
  const invite = await tx.db.friendInvites.token.find(token)
  return invite ? { token: invite.token, inviterId: invite.inviterId } : null
})

export const replaceFriendInvite = procedure({ inviterId: t.string(), token: t.string(), now: t.u64() }, async (ctx, input) => {
  await replaceFriendInviteIn(ctx, [input.inviterId, input.token, input.now])
})

export const cancelFriendInvite = procedure({ inviterId: t.string() }, (tx, { inviterId }) => cancelFriendInviteIn(tx, [inviterId]))

export const calendarFeedByUser = readProcedure(
  { userId: t.string() },
  async (tx, { userId }) => (await tx.db.calendarFeeds.userId.find(userId))?.token,
)

export const replaceCalendarFeed = procedure({ userId: t.string(), token: t.string(), now: t.u64() }, async (ctx, input) => {
  if (!validId(input.userId) || !validId(input.token)) throw new SenderError('Invalid calendar feed')
  const current = await ctx.db.calendarFeeds.userId.find(input.userId)
  if (current) await ctx.db.calendarFeeds.token.delete(current.token)
  await ctx.db.calendarFeeds.insert({ token: input.token, userId: input.userId, createdAt: input.now })
})

export const removeCalendarFeed = procedure({ userId: t.string() }, async (tx, { userId }) => {
  const current = await tx.db.calendarFeeds.userId.find(userId)
  return current ? tx.db.calendarFeeds.token.delete(current.token) : false
})

/**
 * The dates a calendar feed lists for its player: each round deadline of a published league they still play in, and the
 * play day and roster deadline of each tournament they run or entered and still play in. Only these dates and the names
 * the player already sees leave the server, never another player's entry or availability.
 */
export const calendarFeed = readProcedure({ token: t.string() }, async (tx, { token }) => {
  if (token.length > MAX_ID_LENGTH) throw new SenderError('Invalid calendar feed')
  const feed = await tx.db.calendarFeeds.token.find(token)
  if (!feed) return null
  const { userId } = feed
  const leagues = []
  for (const player of await tx.db.groupLeaguePlayers.userId.filter(userId)) {
    if (player.withdrawn) continue
    const league = await tx.db.groupLeagues.id.find(player.leagueId)
    if (league?.publishedAt === undefined) continue
    const group = await tx.db.groups.id.find(league.groupId)
    if (!group || (await tx.db.groupMembers.key.find(JSON.stringify([group.id, userId])))?.status !== 'accepted') continue
    leagues.push({ groupToken: group.token, groupName: group.name, publishedAt: league.publishedAt, deadlines: leagueDeadlines(league) })
  }
  const tournamentIds = new Set<string>()
  for (const row of await tx.db.tournaments.ownerId.filter(userId)) tournamentIds.add(row.id)
  for (const row of await tx.db.tournamentAdmins.userId.filter(userId)) tournamentIds.add(row.tournamentId)
  for (const entry of await tx.db.sealedEventEntries.userId.filter(userId)) {
    if (entry.status !== 'accepted' || entry.droppedAt !== undefined) continue
    const tournament = await tx.db.tournaments.eventId.find(entry.eventId)
    if (tournament) tournamentIds.add(tournament.id)
  }
  const tournaments = []
  for (const id of tournamentIds) {
    const tournament = await tx.db.tournaments.id.find(id)
    const event = tournament && (await tx.db.sealedEvents.id.find(tournament.eventId))
    if (!event) continue
    tournaments.push({ token: tournament.token, name: tournament.name, playsAt: event.playsAt ?? null, sealBy: event.sealBy ?? null })
  }
  return { leagues, tournaments }
})

export const acceptFriendInvite = procedure({ token: t.string(), recipientId: t.string(), now: t.u64() }, (tx, input) =>
  acceptFriendInviteIn(tx, [input.token, input.recipientId, input.now]),
)

export const shareBattle = readProcedure({ userId: t.string(), otherId: t.string() }, async (tx, input) => {
  for (const seat of await tx.db.battleUsers.userId.filter(input.userId)) {
    if (await tx.db.battleUsers.key.find(JSON.stringify([seat.battleId, input.otherId]))) return true
  }
  return false
})

export async function onboardingData(ctx: Context, userId: string) {
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  const tasks = (await ctx.db.userOnboardingTasks.userId.filter(userId)).map(({ task, state }) => ({ task, state }))
  if (tasks.length > 100) throw new SenderError('Too many onboarding tasks')
  const one = { one: sql`1` }
  // One row answers each of these, so none reads everything an active player has.
  const [built, played, friends, owned, entered] = await Promise.all([
    ctx.sql
      .select(one)
      .from(rosters)
      .where(and(eq(rosters.userId, userId), ne(rosters.picks, '[]')))
      .limit(1),
    ctx.sql
      .select(one)
      .from(battleUsers)
      .leftJoin(battleDrafts, eq(battleDrafts.battleId, battleUsers.battleId))
      .where(and(eq(battleUsers.userId, userId), isNull(battleDrafts.battleId)))
      .limit(1),
    acceptedFriendIds(ctx, userId),
    ctx.db.tournaments.ownerId.find(userId),
    ctx.db.sealedEntryHeaders.userId.find(userId),
  ])
  return {
    welcomed: (await ctx.db.userOnboarding.userId.find(userId))?.welcomed ?? false,
    tasks,
    facts: {
      roster: built.length > 0,
      friend: friends.size > 0,
      battle: played.length > 0,
      tournament: Boolean(owned ?? entered),
    },
  }
}

export const onboardingByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  return await onboardingData(tx, userId)
})

export const updateOnboarding = procedure({ userId: t.string(), operation: t.string(), task: t.string() }, (tx, input) =>
  updateOnboardingIn(tx, [input.userId, input.operation, input.task]),
)

export function safeNumber(value: bigint) {
  const number = Number(value)
  if (!Number.isSafeInteger(number)) throw new Error('Product timestamp is outside the supported range')
  return number
}

/** `value` as `JSON.parse(productJson(value))` reads it, without writing the text. */
export function productValue(value: unknown): unknown {
  if (value === undefined || value === null) return null
  if (typeof value === 'bigint') return safeNumber(value)
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(productValue)
  if (typeof (value as { toJSON?: unknown }).toJSON === 'function') return JSON.parse(productJson(value))
  const plain: Record<string, unknown> = {}
  for (const key in value) if (Object.hasOwn(value, key)) plain[key] = productValue((value as Record<string, unknown>)[key])
  return plain
}

export function productJson(value: unknown) {
  return JSON.stringify(value, (_key, field: unknown) => {
    if (typeof field !== 'bigint') return field === undefined ? null : field
    return safeNumber(field)
  })
}

/**
 * Whether the owner answered an event's sharing prompt for this roster before answers moved onto the roster. Either
 * answer counts: a list published there and since made private again was taken back on purpose.
 */
export async function answeredInSealedEvent(tx: Context, roster: StoredRoster) {
  for (const answer of await tx.db.sealedEventRosterSharing.userId.filter(roster.userId))
    if ((await tx.db.sealedEventEntries.key.find(answer.key))?.rosterId === roster.id) return true
  return false
}

/**
 * Keeps on an army fielded on a retiring rules version what its battle reads of that version, before its catalogue
 * goes. Only `freezeBattleRules.ts` sends it, once per army, and an army already frozen keeps what it has.
 */
export const freezeArmyRules = procedure({ battleId: t.string(), seq: t.u32(), frozenRules: t.string() }, async (tx, input) => {
  const row = await tx.db.commands.key.find(JSON.stringify([input.battleId, input.seq]))
  if (!row) throw new SenderError('No such battle command')
  const body = JSON.parse(row.body) as { kind?: unknown; roster?: { frozenRules?: unknown } }
  if (body.kind !== 'attach-roster' || !body.roster) throw new SenderError('Only a fielded army is frozen')
  if (body.roster.frozenRules) return { changed: false }
  const frozenRules = decodePayload(frozenArmyRulesSchema, input.frozenRules, 'Invalid frozen rules')
  const frozen = { ...body, roster: { ...body.roster, frozenRules } }
  // A stored command the schema refuses drops out of its battle's log, so one that would is never written.
  if (!commandSchema.safeParse(frozen).success) throw new SenderError('Frozen army does not fit its battle')
  await tx.db.commands.key.update({ ...row, body: JSON.stringify(frozen) })
  signalBattle(tx, input.battleId, 'rules')
  await touchBattleSeats(tx, input.battleId)
  await touchBattle(tx, input.battleId)
  return { changed: true }
})

export const rosterInput = z
  .object({
    id: idInput,
    userId: idInput,
    name: z.string().max(80),
    automaticName: z
      .unknown()
      .optional()
      .transform((value) => value === true),
    catalogueId: idInput,
    detachmentId: z.string().max(1_000).nullable(),
    disposition: z.string().max(MAX_ID_LENGTH).nullable(),
    limit: z.number().int().min(0).max(10_000),
    pointsBudget: z.number().nullish(),
    picks: z.string().max(1_000_000),
    prep: z.string().max(100_000).nullable(),
    tags: z.string().max(10_000),
    waivedRules: z.string().max(10_000),
    optionalRules: z.string().max(10_000),
    borrowedDetachmentId: z.string().max(MAX_ID_LENGTH).nullable(),
    baseRosterId: z
      .string()
      .max(MAX_ID_LENGTH)
      .nullish()
      .transform((value) => value ?? null),
    copiedFromRosterId: z
      .string()
      .max(MAX_ID_LENGTH)
      .nullish()
      .transform((value) => value ?? null),
    visibility: z.enum(ROSTER_VISIBILITIES),
    source: z.enum(ROSTER_SOURCES),
    // Sent by servers that start a choice on its printed default; a save from an older one keeps its units' cheapest.
    printedDefaults: z.literal(true).optional(),
    // Sent by clients that read the printed abilities a customisation takes away; a save from an older one keeps them.
    removedAbilities: z.literal(true).optional(),
    // Sent by clients that read a unit's customisation; a save from an older one keeps each unit's stored one.
    customUnits: z.literal(true).optional(),
    // Sent by clients that read Combat Patrol lists; a save from an older one keeps what a stored one fields.
    combatPatrols: z.literal(true).optional(),
    /** The version a save was written against; `saveRoster` refuses it over a roster saved since. */
    expectedUpdatedAt: z.number().int().nonnegative().optional(),
    now: z.number().int().nonnegative(),
  })
  .refine(({ limit, pointsBudget }) => !pointsBudgetError(limit, pointsBudget))

export function parseRoster(payload: string) {
  const row = decodePayload(rosterInput, payload, 'Invalid roster')
  const parsed = migrateStoredRoster({
    ...row,
    /** Undefined when the client predates custom budgets, so its save keeps the stored one. */
    pointsBudget: row.pointsBudget === undefined ? undefined : customPointsBudget(row.limit, row.pointsBudget),
  })
  // An older device can still send IDs the maps move, a folded rules version's among them (`sentRosterIds` leaves that
  // ID alone), so a save stores the IDs they give: every stored roster then holds current IDs and reads as stored.
  const picks = JSON.parse(parsed.picks) as RosterPick[]
  const read = currentRosterIds({
    catalogueId: parsed.catalogueId,
    detachmentIds: JSON.parse(parsed.detachmentId) as string[],
    borrowedDetachmentId: parsed.borrowedDetachmentId,
    picks,
  })
  const picksMoved = JSON.stringify(read.picks) !== JSON.stringify(picks)
  return {
    ...parsed,
    catalogueId: read.catalogueId,
    detachmentId: JSON.stringify(read.detachmentIds),
    borrowedDetachmentId: read.borrowedDetachmentId ?? null,
    picks: picksMoved ? JSON.stringify(read.picks) : parsed.picks,
    /** The maps moved a pick's IDs, so the save checks the stored picks still read (`saveRosterIn`). */
    picksMoved,
  }
}
