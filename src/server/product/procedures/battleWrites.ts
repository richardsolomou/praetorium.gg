import { z } from 'zod'
import { importedCommandRefusal, reduceBattle, validate, type BattleState, type Command, type LoggedCommand } from '../../../core/battle'
import { openPlaces, stillFilling } from '../../../core/battleSeats'
import { entryIdSchema } from '../../../core/idSchemas'
import { isPlayerDefaults } from '../../../core/playerDefaults'
import {
  changedRosterTags,
  liveRosterTags,
  NO_ROSTER_TAGS,
  rosterTagChangeSchema,
  rosterTagsSchema,
  tagsFromFolders,
  tagsOn,
  type RosterTags,
} from '../../../core/rosterTags'
import { matchupPairingSchema, RECENT_MATCHUP_LIMIT, recentMatchupSchema } from '../../../core/recentMatchups'
import { simulatorPairing } from '../../../contracts/simulatorState'
import { favouriteDetachmentFamily, pairingFamily, storedFactionRead } from '../../preferenceIds'
import { isRetiredTourTask, onboardingTaskIds, tourTaskIds } from '../../../core/onboarding'
import { alliedSealedEventRosterLimit } from '../../../core/sealedEvent'
import { FIXTURE_GROUP_LOCKED, HIDDEN_LIST_GAME_SIDES } from '../../../core/group'
import { boundedProgress, countsAsList, MAX_COLLECTION_MODELS, MAX_COUNTS_AS, wishMove } from '../../../core/collection'
import { groupBy } from '../../../core/collections'
import { guestSeatId, isGuestSeat } from '../../../core/newBattle'
import { externalPlayerKey } from '../../../core/importSources'
import { SenderError, t, type Context, type RowOf, procedure, readProcedure } from '../runtime'
import type * as schema from '../../../db/schema'
import {
  markFreezePending,
  dropBattleSummaries,
  appendOrganizerCommand,
  battleData,
  battleSeats,
  battleGroupIds,
  isGroupMember,
  battleState,
  byJoined,
  claimImportedIn,
  decodePayload,
  deleteBattle,
  dropCollectionRowPhotos,
  endLoan,
  finishedAt,
  fixClock,
  friendshipBetween,
  friendshipKey,
  fixtureGroupId,
  fixtureOrganizerIds,
  GROUP_MEMBERS_ONLY,
  groupActivities,
  heldSide,
  idInput,
  indexGroupBattle,
  leagueGameHosts,
  MAX_ID_LENGTH,
  movesFixture,
  newBattle,
  NOT_A_FIXTURE,
  onboardingData,
  openFixture,
  productJson,
  resolveBattleNotices,
  resolveFriendRequests,
  retireBattleInvite,
  safeNumber,
  seatExternalPlayer,
  signalBattle,
  touchAdmin,
  touchBattle,
  touchBattleSeats,
  touchCollection,
  touchFriends,
  touchGroup,
  touchProduct,
  touchPublic,
  validId,
  summariesOf,
} from '.'

/** The hold outlasts the entry. */
export async function holdToSide(ctx: Context, event: RowOf<typeof schema.sealedEvents>, entry: RowOf<typeof schema.sealedEventEntries>) {
  const held = await heldSide(ctx, event, entry.userId, entry)
  if (held === undefined) return
  const locks = z.record(z.string(), z.string()).parse(JSON.parse(event.sideLocks ?? '{}'))
  await ctx.db.sealedEvents.id.update({
    ...(await ctx.db.sealedEvents.id.find(event.id))!,
    sideLocks: JSON.stringify({ ...locks, [entry.userId]: held }),
  })
}

export function hiddenListGameSeat(
  format: string | undefined,
  rosterLimit: number | undefined,
  side: (typeof HIDDEN_LIST_GAME_SIDES)[number],
) {
  if (rosterLimit === undefined) return null
  const allied = alliedSealedEventRosterLimit(rosterLimit)
  if (format === '2v1' && side === 'solo') return { teamId: undefined, requiredLimit: rosterLimit, places: 1 }
  if (format === '2v1' && side === 'pair') return { teamId: 'pair', requiredLimit: allied, places: 2 }
  if (format === '2v2' && (side === 'team-1' || side === 'team-2')) return { teamId: side, requiredLimit: allied, places: 2 }
  return null
}

export async function unfinishedPlayers(ctx: Context, battleIds: readonly string[]) {
  const summaries = await summariesOf(ctx, battleIds)
  const unfinished = [...summaries].flatMap(([battleId, summary]) => (summary.finishedAt === undefined ? [battleId] : []))
  return [...new Set((await ctx.db.battleUsers.battleId.filterAny(unfinished)).map((seat) => seat.userId))]
}

export async function playedPairs(ctx: Context, battleIds: readonly string[]) {
  const pairs = new Set<string>()
  const allSeats = await ctx.db.battleUsers.battleId.filterAny(battleIds)
  for (const battleId of battleIds) {
    const seats = allSeats.filter((seat) => seat.battleId === battleId)
    for (const one of seats)
      for (const other of seats)
        if (one.side !== other.side && one.userId < other.userId) pairs.add(JSON.stringify([one.userId, other.userId]))
  }
  return [...pairs].map((pair) => JSON.parse(pair) as [string, string])
}

export const groupsVisibleTo = readProcedure({ userId: t.string(), limit: t.u32() }, async (tx, { userId, limit }) => {
  if (userId.length > MAX_ID_LENGTH || limit < 1 || limit > 100) throw new SenderError('Invalid group list')
  // Someone still waiting to be let in since before links let anyone in doesn't get the link that would.
  const memberships = userId ? (await tx.db.groupMembers.userId.filter(userId)).filter((row) => row.status === 'accepted') : []
  const own = new Map(memberships.map((row) => [row.groupId, row] as const))
  const groups = []
  let scanned = 0
  for (const group of await tx.db.groups.iter()) {
    if (++scanned > 100_000) throw new SenderError('Group list is too large')
    if (group.visibility === 'public' || own.has(group.id)) groups.push(group)
  }
  groups.sort((a, b) => Number(own.has(b.id)) - Number(own.has(a.id)) || Number(b.createdAt - a.createdAt))
  const listed = groups.slice(0, limit)
  const listedIds = listed.map((group) => group.id)
  const [members, activities] = await Promise.all([tx.db.groupMembers.groupId.filterAny(listedIds), groupActivities(tx, listedIds)])
  const membersOf = groupBy(members.sort(byJoined), (member) => member.groupId)
  return listed.map((group) => {
    const inGroup = membersOf.get(group.id) ?? []
    const ownMember = own.get(group.id)
    return {
      group,
      adminIds: inGroup.filter((member) => member.role === 'admin').map((member) => member.userId),
      memberCount: inGroup.filter((member) => member.status === 'accepted').length,
      ...(activities.get(group.id) ?? { battleCount: 0, lastBattleAt: null }),
      ownMember: ownMember ? { status: ownMember.status, role: ownMember.role } : null,
    }
  })
})

export const battleGroups = readProcedure({ battleId: t.string(), viewerId: t.string() }, async (tx, { battleId, viewerId }) => {
  if (battleId.length > MAX_ID_LENGTH) throw new SenderError('Invalid battle')
  const summary = (group: RowOf<typeof schema.groups>) => ({
    id: group.id,
    token: group.token,
    name: group.name,
  })
  const currentId = (await tx.db.groupBattles.battleId.find(battleId))?.groupId
  // A group's token lets whoever holds it in, and a seat may belong to somebody outside the group.
  const current = currentId && (await isGroupMember(tx, currentId, viewerId)) ? await tx.db.groups.id.find(currentId) : undefined
  const fixture = await fixtureGroupId(tx, battleId)
  const options = []
  for (const groupId of await battleGroupIds(tx, (await battleSeats(tx, battleId)).seats)) {
    if (fixture !== null && groupId !== fixture) continue
    const group = await tx.db.groups.id.find(groupId)
    if (group) options.push(summary(group))
  }
  return {
    current: current ? summary(current) : null,
    options,
    // A fixture moved out before that was refused can still be put back.
    locked: fixture !== null && fixture === currentId,
  }
})

/** Saved actions replay through the same functions as live calls, so arguments arrive untyped. */
export const textArg = z.string().max(2_000_000)
export const timestampArg = z.preprocess(
  (value) => (typeof value === 'bigint' ? safeNumber(value) : value),
  z.number().int().nonnegative().transform(BigInt),
)

type BattleSeat = { id: string; side: number; guestName?: string }

export async function insertBattle(
  ctx: Context,
  { id, token, now, by, seats }: { id: string; token: string; now: number; by: string; seats: readonly BattleSeat[] },
  initialCommands: readonly Command[],
  refusal: (state: BattleState, command: Command) => string | null | Promise<string | null>,
  times: readonly number[] = [],
) {
  await ctx.db.battles.insert({ id, token, createdAt: BigInt(now) })
  for (const [index, seat] of seats.entries()) {
    await ctx.db.battleUsers.insert({
      key: JSON.stringify([id, seat.id]),
      battleId: id,
      userId: seat.id,
      side: seat.side,
      joinedAt: BigInt(now + index),
      guestName: seat.guestName,
    })
    await touchProduct(ctx, seat.id, 'battles', 'onboarding')
  }
  await touchBattle(ctx, id)
  // A copied battle arrives finished, so it can change the leaderboard.
  if (initialCommands.length) await touchPublic(ctx, 'standings')
  touchAdmin(ctx)
  const log: LoggedCommand[] = []
  for (const [index, command] of initialCommands.entries()) {
    const refused = await refusal(
      reduceBattle(
        seats.map((seat) => seat.id),
        log,
        seats.map((seat) => seat.side),
      ),
      command,
    )
    if (refused) throw new SenderError(`new battle command was refused: ${refused}`)
    const seq = index + 1
    const at = Math.max(now, times[index] ?? now, log.at(-1)?.at ?? now)
    await ctx.db.commands.insert({
      key: JSON.stringify([id, seq]),
      battleId: id,
      seq,
      userId: by,
      at: BigInt(at),
      body: JSON.stringify(command),
    })
    // A sealed or created battle's list fielded without a freeze freezes off the click, as an appended one does.
    await markFreezePending(ctx, id, seq, command)
    signalBattle(ctx, id, 'log', seq)
    log.push({ seq, by, at, command })
  }
}

export async function createBattleIn(tx: Context, args: unknown[]) {
  const [payload] = z.tuple([textArg]).parse(args)
  const battle = decodePayload(newBattle, payload, 'Invalid battle')
  const { id, token, userId, allyIds, opponentIds, guestNames, initialCommands, now, imported, draft } = battle
  if (draft) {
    if (allyIds.length || opponentIds.length || guestNames.length || imported || battle.fixtureKey !== undefined)
      throw new SenderError('Invalid battle seats')
    const untouched = await untouchedDraft(tx, userId, initialCommands)
    if (untouched) return await battleData(tx, untouched)
  }
  const seats: BattleSeat[] = [
    { id: userId, side: 0 },
    ...allyIds.map((seatId) => ({ id: seatId, side: 0 })),
    ...opponentIds.map((seatId) => ({ id: seatId, side: 1 })),
    ...guestNames.map((guestName, at) => ({ id: guestSeatId(id, at), side: 1, guestName })),
  ]
  if (
    seats.length > 4 ||
    (!draft && !seats.some((seat) => seat.side === 1)) ||
    [userId, ...allyIds, ...opponentIds].some(isGuestSeat) ||
    new Set(seats.map((seat) => seat.id)).size !== seats.length
  )
    throw new SenderError('Invalid battle seats')
  if (imported) {
    const [importer, opponent] = imported.players.map((player) => externalPlayerKey(imported.source, player))
    if (
      seats.length !== 2 ||
      !guestNames.length ||
      battle.fixtureKey !== undefined ||
      imported.times.length !== initialCommands.length ||
      (await tx.db.externalAccounts.key.find(importer!))?.userId !== userId
    )
      throw new SenderError('Invalid imported battle')
    const key = JSON.stringify([imported.source, imported.sourceId])
    if (await tx.db.battleImports.key.find(key)) throw new SenderError('Battle already imported')
    await insertBattle(
      tx,
      { id, token, now, by: userId, seats },
      initialCommands,
      (state, command) => importedCommandRefusal(state, userId, command),
      imported.times,
    )
    await tx.db.battleImports.insert({ battleId: id, key })
    for (const [at, player] of [importer!, opponent!].entries())
      await tx.db.importedSeats.insert({ key: JSON.stringify([id, seats[at]!.id]), battleId: id, player })
    // An opponent who proved the source account is theirs plays their own seat from the start.
    const linked = (await tx.db.externalAccounts.key.find(opponent!))?.userId
    if (linked && linked !== userId) await seatExternalPlayer(tx, opponent!, linked, id)
    return await battleData(tx, id)
  }
  const opened = battle.fixtureKey === undefined ? undefined : await openFixture(tx, battle.fixtureKey, battle)
  const sealedLeague = opened && (await tx.db.groups.id.find(opened.league.groupId))
  // A league that sealed lists plays its fixtures with them, through its game's battles alone.
  if (sealedLeague && (await leagueGameHosts(tx, sealedLeague, opened.league.id)).length) throw new SenderError(NOT_A_FIXTURE)
  await insertBattle(
    tx,
    { id, token, now, by: userId, seats },
    initialCommands,
    async (state, command) =>
      validate(state, userId, command, command.kind === 'fix-clock' && opened !== undefined) ??
      (command.kind === 'set-battle-group' &&
      command.groupId &&
      !(await battleGroupIds(tx, (await battleData(tx, id)).seats)).includes(command.groupId)
        ? GROUP_MEMBERS_ONLY
        : null),
  )
  if (initialCommands.some((command) => command.kind === 'set-battle-group')) await indexGroupBattle(tx, id)
  if (draft) await tx.db.battleDrafts.insert({ battleId: id, userId, listed: false })
  if (opened) {
    const { fixture, league } = opened
    await tx.db.roundPairings.key.update({ ...fixture, battleId: id })
    await tx.db.eventBattles.insert({ battleId: id, eventId: league.id })
    // The server built the fixture's clock from an earlier read, so the league's limit now is the one that holds.
    await fixClock(tx, id, league.clockLimitMinutes ?? null, userId)
    await touchGroup(tx, league.groupId)
  }
  return await battleData(tx, id)
}

/**
 * Both branches share one transaction, so of two imports racing to create the game, the loser retries and finds the other's
 * battle.
 */
export const importBattle = procedure({ payload: t.string() }, async (tx, { payload }) => {
  const { userId, imported } = decodePayload(newBattle, payload, 'Invalid battle')
  if (!imported) throw new SenderError('Invalid imported battle')
  // Runs first, and refuses anyone but who holds the source account now, whichever branch follows.
  const found = await claimImportedIn(tx, { source: imported.source, sourceId: imported.sourceId, userId, playerId: imported.players[0] })
  if (found !== 'absent') return found
  await createBattleIn(tx, [payload])
  return 'imported'
})

export async function removeBattleIn(tx: Context, args: unknown[]) {
  const [battleId, userId] = z.tuple([textArg, textArg]).parse(args)
  if ((await battleOpener(tx, battleId)) !== userId) return false
  // Who has which list left folds from a list elimination league's battles, so a result goes only with the people who may change it.
  const link = (await finishedAt(tx, battleId)) === null ? undefined : await tx.db.eventBattles.battleId.find(battleId)
  const league = link && ((await tx.db.groupLeagues.id.find(link.eventId)) ?? (await tx.db.pastGroupLeagues.id.find(link.eventId)))
  if (league?.listsEach !== undefined && !(await fixtureOrganizerIds(tx, battleId))?.includes(userId)) return false
  await deleteBattle(tx, battleId)
  return true
}

async function battleOpener(ctx: Context, battleId: string) {
  return (await ctx.db.battleUsers.battleId.filter(battleId))
    .filter((seat) => seat.side === 0)
    .sort((left, right) => Number(left.joinedAt - right.joinedAt))[0]?.userId
}

/** Starting another draft reuses one with the same settings and nothing done to it, rather than piling them up. */
async function untouchedDraft(ctx: Context, userId: string, initialCommands: readonly Command[]) {
  const opening = initialCommands.map((command) => JSON.stringify(command))
  for (const { battleId } of await ctx.db.battleDrafts.userId.filter(userId)) {
    const seats = await ctx.db.battleUsers.battleId.filter(battleId)
    const commands = (await ctx.db.commands.battleId.filter(battleId)).map((command) => command.body)
    if (seats.length === 1 && JSON.stringify(commands) === JSON.stringify(opening) && !(await ctx.db.battleInvites.battleId.find(battleId)))
      return battleId
  }
  return undefined
}

/** Returns whether this is the first time the draft is listed. */
export async function settleDraft(ctx: Context, battleId: string) {
  const draft = await ctx.db.battleDrafts.battleId.find(battleId)
  if (!draft || stillFilling((await battleState(ctx, battleId)).state)) return false
  await ctx.db.battleDrafts.battleId.delete(battleId)
  await retireBattleInvite(ctx, battleId)
  for (const seat of await ctx.db.battleUsers.battleId.filter(battleId)) await touchProduct(ctx, seat.userId, 'battles', 'onboarding')
  await touchBattle(ctx, battleId)
  return !draft.listed
}

/** A seat the table plays never shares a battle's link. */
async function seatedAccount(ctx: Context, battleId: string, userId: string) {
  const seat = await ctx.db.battleUsers.key.find(JSON.stringify([battleId, userId]))
  return Boolean(seat && seat.guestName === undefined && !(await ctx.db.practiceOpponents.userId.find(userId)))
}

const seatSide = z.union([z.literal(0), z.literal(1)])

export const seatPlayer = z.strictObject({
  battleId: idInput,
  userId: idInput,
  side: seatSide,
  /** The player themselves through the battle's link, or its opener seating a practice opponent they play. */
  by: idInput,
  invite: idInput.optional(),
  now: z.number().int().nonnegative(),
})

export const seatBattlePlayer = procedure({ payload: t.string() }, async (tx, { payload }) => {
  const input = decodePayload(seatPlayer, textArg.parse(payload), 'Invalid seat')
  if (isGuestSeat(input.userId)) throw new SenderError('Invalid user ID')
  if (!(await tx.db.battles.id.find(input.battleId))) return 'missing'
  if (input.by === input.userId) {
    const invite = await tx.db.battleInvites.battleId.find(input.battleId)
    if (!invite || invite.invite !== input.invite) return 'missing'
  } else if ((await battleOpener(tx, input.battleId)) !== input.by || !(await tx.db.practiceOpponents.userId.find(input.userId)))
    return 'not-yours'
  const { seats, state } = await battleState(tx, input.battleId)
  if (seats.some((seat) => seat.id === input.userId)) return 'seated'
  if (state.status !== 'setup') return 'started'
  if (!openPlaces(state)[input.side]) return 'full'
  await takePlaces(tx, input.battleId, seats, [input], input.now)
  // A practice opponent's battles are nobody else's to watch.
  if (input.by !== input.userId) await dropBattleSummaries(tx, input.battleId)
  await fillSharedGroup(tx, input.battleId)
  await settleDraft(tx, input.battleId)
  return 'joined'
})

async function takePlaces(
  tx: Context,
  battleId: string,
  seats: readonly { id: string }[],
  joining: readonly { userId: string; side: 0 | 1 }[],
  now: number,
) {
  for (const [index, { userId, side }] of joining.entries())
    await tx.db.battleUsers.insert({ key: JSON.stringify([battleId, userId]), battleId, userId, side, joinedAt: BigInt(now + index) })
  const joiningIds = joining.map(({ userId }) => userId)
  const invite = await tx.db.battleInvites.battleId.find(battleId)
  if (invite?.invitedIds.some((id) => joiningIds.includes(id)))
    await tx.db.battleInvites.battleId.update({ ...invite, invitedIds: invite.invitedIds.filter((id) => !joiningIds.includes(id)) })
  for (const seat of seats) await touchProduct(tx, seat.id, 'battles', 'onboarding')
  // An invitation they already read now leads to this battle; answering their notices below moves only unread ones.
  for (const userId of joiningIds) await touchProduct(tx, userId, 'battles', 'onboarding', 'notifications')
  await resolveBattleNotices(tx, battleId, joiningIds)
  await touchBattle(tx, battleId)
}

const seatGroupInput = z.strictObject({
  battleId: idInput,
  by: idInput,
  groupId: idInput,
  seats: z.array(z.object({ userId: idInput, side: seatSide })).max(3),
  now: z.number().int().nonnegative(),
})

/**
 * Seats a group's members and counts the battle for it, or changes nothing: a seat shows its player the group's link, so nobody may
 * be left in one beside a group they are not in.
 */
export const seatBattleGroup = procedure({ payload: t.string() }, async (tx, { payload }) => {
  const { battleId, by, groupId, now, ...input } = decodePayload(seatGroupInput, textArg.parse(payload), 'Invalid seats')
  if (!(await tx.db.battles.id.find(battleId))) return { outcome: 'missing' }
  if ((await battleOpener(tx, battleId)) !== by) return { outcome: 'not-yours' }
  const before = await battleState(tx, battleId)
  const { seats, state } = before
  // A repeated request finds them seated already.
  const joining = input.seats.filter(({ userId }) => !seats.some((seat) => seat.id === userId))
  const table = [...seats.map((seat) => seat.id), ...joining.map((seat) => seat.userId)]
  if (new Set(table).size !== table.length) throw new SenderError('Invalid seats')
  for (const id of table) if (!(await isGroupMember(tx, groupId, id))) return { outcome: 'members-only' }
  if (state.status !== 'setup') return { outcome: 'started' }
  const command = { kind: 'set-battle-group' as const, groupId }
  const reason = validate(state, by, command, false) ?? ((await movesFixture(tx, battleId, state, command)) ? FIXTURE_GROUP_LOCKED : null)
  if (reason) return { outcome: 'refused', reason }
  const open = openPlaces(state)
  if (([0, 1] as const).some((side) => joining.filter((seat) => seat.side === side).length > open[side])) return { outcome: 'full' }
  if (joining.length) await takePlaces(tx, battleId, seats, joining, now)
  if (state.groupId !== groupId) {
    await appendOrganizerCommand(tx, { battleId, ...before }, by, command)
    await indexGroupBattle(tx, battleId)
  }
  await settleDraft(tx, battleId)
  return { outcome: 'seated', joined: joining.map(({ userId }) => userId) }
})

/**
 * Once everyone is seated, a battle counts for the one group they all share, unless a player has chosen, and stops counting for a
 * group that a newcomer isn't in. One scored by hand never counts for a group.
 */
async function fillSharedGroup(ctx: Context, battleId: string) {
  const battle = { battleId, ...(await battleState(ctx, battleId)) }
  const { seats, log, state } = battle
  // A league's game keeps its league's group, whatever seats are added to it.
  if (openPlaces(state).some(Boolean) || (await fixtureGroupId(ctx, battleId)) !== null) return
  const shared = await battleGroupIds(ctx, seats)
  const undone = new Set(log.flatMap(({ command }) => (command.kind === 'undo' ? [command.target] : [])))
  // A player's own choice that stands, or a fill a player took back.
  const chosen = log.some(({ seq, command }) => command.kind === 'set-battle-group' && undone.has(seq) === Boolean(command.filled))
  const kept = state.groupId && shared.includes(state.groupId) ? state.groupId : null
  const [only, ...others] = state.settings.missionPackId === null ? [] : shared
  const groupId = kept ?? (chosen || others.length ? null : (only ?? null))
  if (groupId === state.groupId) return
  // In the opener's name, as a command of a player who is removed later stops counting.
  const opener = (await battleOpener(ctx, battleId))!
  const command: Command = { kind: 'set-battle-group', groupId, filled: true }
  if (validate(state, opener, command)) return
  await appendOrganizerCommand(ctx, battle, opener, command)
  await indexGroupBattle(ctx, battleId)
}

/** A battle already listed goes back to being a draft until the place fills again. */
export async function removeBattlePlayerIn(tx: Context, args: unknown[]) {
  const [battleId, by, userId] = z.tuple([textArg, textArg, textArg]).parse(args)
  if ((await battleOpener(tx, battleId)) !== by || by === userId) return false
  const seat = await tx.db.battleUsers.key.find(JSON.stringify([battleId, userId]))
  if (!seat || seat.guestName !== undefined) return false
  // Only a battle started alone has places to reopen: one that named its players, such as a league fixture, keeps them even if a
  // later setup change counts places.
  const opening = await tx.db.commands.key.find(JSON.stringify([battleId, 1]))
  if (!opening || !(JSON.parse(opening.body) as { places?: unknown }).places || (await battleState(tx, battleId)).state.status !== 'setup')
    return false
  await touchBattleSeats(tx, battleId)
  for (const player of await tx.db.battleUsers.battleId.filter(battleId)) await touchProduct(tx, player.userId, 'battles', 'onboarding')
  await tx.db.battleUsers.key.delete(seat.key)
  // An invitation they hold leads to its link again rather than this battle, even one already read, which nothing else refreshes.
  await touchProduct(tx, userId, 'notifications')
  // Back to a draft, so no seat's summary may stay.
  await dropBattleSummaries(tx, battleId)
  // The link they joined through would let them straight back in, so the creator shares a new one.
  await retireBattleInvite(tx, battleId)
  if (!(await tx.db.battleDrafts.battleId.find(battleId))) await tx.db.battleDrafts.insert({ battleId, userId: by, listed: true })
  await touchBattle(tx, battleId)
  return true
}

export async function battleInviteIn(tx: Context, args: unknown[]) {
  const [battleId, by, invite, inviteeId] = z.tuple([textArg, textArg, textArg, textArg.optional()]).parse(args)
  if (!(await seatedAccount(tx, battleId, by)) || !validId(invite) || (inviteeId !== undefined && !validId(inviteeId))) return null
  const current = await tx.db.battleInvites.battleId.find(battleId)
  const invitedIds = [...new Set([...(current?.invitedIds ?? []), ...(inviteeId ? [inviteeId] : [])])].slice(-8)
  if (current) await tx.db.battleInvites.battleId.update({ ...current, invitedIds })
  else await tx.db.battleInvites.insert({ battleId, invite, invitedIds })
  await touchBattleSeats(tx, battleId)
  return { invite: current?.invite ?? invite, invitedIds }
}

export async function stopBattleInviteIn(tx: Context, args: unknown[]) {
  const [battleId, by] = z.tuple([textArg, textArg]).parse(args)
  if (!(await seatedAccount(tx, battleId, by))) return false
  const removed = await retireBattleInvite(tx, battleId)
  if (removed) await touchBattleSeats(tx, battleId)
  return removed
}

export async function requestFriendIn(tx: Context, args: unknown[]) {
  const [requesterId, addresseeId, now] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  const key = friendshipKey(requesterId, addresseeId)
  if (await friendshipBetween(tx, requesterId, addresseeId)) return false
  await tx.db.friendships.insert({
    key,
    requesterId,
    addresseeId,
    requestedAt: now,
  })
  await touchFriends(tx, requesterId, addresseeId)
  return true
}

export async function acceptFriendIn(tx: Context, args: unknown[]) {
  const [requesterId, addresseeId, now] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  const current = await tx.db.friendships.key.find(friendshipKey(requesterId, addresseeId))
  if (!current || current.acceptedAt !== undefined) return false
  await tx.db.friendships.key.update({ ...current, acceptedAt: now })
  await touchFriends(tx, requesterId, addresseeId)
  await resolveFriendRequests(tx, requesterId, addresseeId)
  return true
}

export async function rejectFriendIn(tx: Context, args: unknown[]) {
  const [requesterId, addresseeId] = z.tuple([textArg, textArg]).parse(args)
  const current = await tx.db.friendships.key.find(friendshipKey(requesterId, addresseeId))
  if (!current || current.acceptedAt !== undefined) return false
  const deleted = await tx.db.friendships.key.delete(current.key)
  if (deleted) await touchFriends(tx, requesterId, addresseeId)
  await resolveFriendRequests(tx, requesterId, addresseeId)
  return deleted
}

export async function removeFriendIn(tx: Context, args: unknown[]) {
  const [leftId, rightId] = z.tuple([textArg, textArg]).parse(args)
  const current = await friendshipBetween(tx, leftId, rightId)
  if (!current) return false
  const deleted = await tx.db.friendships.key.delete(current.key)
  if (deleted) await touchFriends(tx, current.requesterId, current.addresseeId)
  await resolveFriendRequests(tx, leftId, rightId)
  for (const [ownerId, borrowerId] of [
    [leftId, rightId],
    [rightId, leftId],
  ] as const)
    for (const loan of await tx.db.rosterLoans.borrowerId.filter(borrowerId)) if (loan.ownerId === ownerId) await endLoan(tx, loan)
  return deleted
}

export async function replaceFriendInviteIn(ctx: Context, args: unknown[]) {
  const [inviterId, token, now] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  if (!validId(inviterId) || !validId(token)) throw new SenderError('Invalid invite')
  const current = await ctx.db.friendInvites.inviterId.find(inviterId)
  if (current) await ctx.db.friendInvites.token.delete(current.token)
  await ctx.db.friendInvites.insert({ inviterId, token, createdAt: now })
  await touchProduct(ctx, inviterId, 'invites')
  await touchPublic(ctx, 'invites')
}

export async function cancelFriendInviteIn(tx: Context, args: unknown[]) {
  const [inviterId] = z.tuple([textArg]).parse(args)
  const current = await tx.db.friendInvites.inviterId.find(inviterId)
  if (!current) return false
  const deleted = await tx.db.friendInvites.token.delete(current.token)
  if (deleted) {
    await touchProduct(tx, inviterId, 'invites')
    await touchPublic(tx, 'invites')
  }
  return deleted
}

export async function acceptFriendInviteIn(tx: Context, args: unknown[]) {
  const [token, recipientId, now] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  const invite = await tx.db.friendInvites.token.find(token)
  if (!invite) return 'missing'
  if (invite.inviterId === recipientId) return 'self'
  const relationship = await friendshipBetween(tx, invite.inviterId, recipientId)
  if (relationship?.acceptedAt !== undefined) return 'already-friends'
  if (relationship) await tx.db.friendships.key.update({ ...relationship, acceptedAt: now })
  else {
    await tx.db.friendships.insert({
      key: friendshipKey(invite.inviterId, recipientId),
      requesterId: invite.inviterId,
      addresseeId: recipientId,
      requestedAt: now,
      acceptedAt: now,
    })
  }
  await tx.db.friendInvites.token.delete(token)
  await touchFriends(tx, invite.inviterId, recipientId)
  await resolveFriendRequests(tx, invite.inviterId, recipientId)
  await touchProduct(tx, invite.inviterId, 'invites')
  await touchPublic(tx, 'invites')
  return { inviterId: invite.inviterId }
}

export async function updateOnboardingIn(tx: Context, args: unknown[]) {
  const [userId, operation, task] = z.tuple([textArg, textArg, textArg]).parse(args)
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  if (operation !== 'complete') throw new SenderError('Invalid onboarding operation')
  if (!isRetiredTourTask(task)) {
    if (!(onboardingTaskIds as readonly string[]).includes(task)) throw new SenderError('Invalid onboarding task')
    if (!(tourTaskIds as readonly string[]).includes(task)) throw new SenderError('Invalid onboarding completion')
    const key = JSON.stringify([userId, task])
    const row = { key, userId, task, state: 'completed' }
    await tx.db.userOnboardingTasks.key.upsert(row)
  }
  await touchProduct(tx, userId, 'onboarding')
  return await onboardingData(tx, userId)
}

async function migrateCollectionHeart(ctx: Context, row: { key: string; userId: string; entryId: string; at: bigint; models?: number }) {
  if (row.models !== undefined) return false
  const key = JSON.stringify([row.userId, row.entryId])
  if (!(await ctx.db.favouriteDatasheets.key.find(key)))
    await ctx.db.favouriteDatasheets.insert({ key, userId: row.userId, entryId: row.entryId, at: row.at })
  await dropCollectionRowPhotos(ctx, row.key)
  await ctx.db.collection.key.delete(row.key)
  return true
}

export async function moveHeartsToFavourites(ctx: Context, userId: string) {
  let hearts = 0
  for (const row of await ctx.db.collection.userId.filter(userId)) if (await migrateCollectionHeart(ctx, row)) hearts++
  if (hearts) await touchProduct(ctx, userId, 'collection', 'favourites')
}

export async function addToCollectionIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, at] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  await moveHeartsToFavourites(ctx, userId)
  const key = JSON.stringify([userId, entryId])
  if (!(await ctx.db.collection.key.find(key))) {
    await ctx.db.collection.insert({ key, userId, entryId, at, models: 1 })
    await touchCollection(ctx, userId)
  }
}

export async function removeFromCollectionIn(ctx: Context, args: unknown[]) {
  const [userId, entryId] = z.tuple([textArg, textArg]).parse(args)
  await moveHeartsToFavourites(ctx, userId)
  const key = JSON.stringify([userId, entryId])
  await dropCollectionRowPhotos(ctx, key)
  if (await ctx.db.collection.key.delete(key)) await touchCollection(ctx, userId)
}

export async function setCollectionModelsIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, models, at] = z
    .tuple([textArg, textArg, z.number().int().min(1).max(MAX_COLLECTION_MODELS), timestampArg])
    .parse(args)
  await moveHeartsToFavourites(ctx, userId)
  const key = JSON.stringify([userId, entryId])
  const current = await ctx.db.collection.key.find(key)
  if (current)
    await ctx.db.collection.key.update({
      ...current,
      models,
      ...boundedProgress(models, { built: current.built ?? 0, painted: current.painted ?? 0 }),
    })
  else await ctx.db.collection.insert({ key, userId, entryId, at, models })
  await touchCollection(ctx, userId)
}

/** Counts above what is owned are lowered rather than refused, because another device may have lowered the owned count first. */
export async function setCollectionProgressIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, built, painted] = z
    .tuple([textArg, textArg, z.number().int().min(0).max(MAX_COLLECTION_MODELS), z.number().int().min(0).max(MAX_COLLECTION_MODELS)])
    .parse(args)
  await moveHeartsToFavourites(ctx, userId)
  const current = await ctx.db.collection.key.find(JSON.stringify([userId, entryId]))
  if (!current) throw new SenderError('Add this datasheet to your collection before counting built or painted models')
  await ctx.db.collection.key.update({ ...current, ...boundedProgress(current.models ?? 1, { built, painted }) })
  await touchCollection(ctx, userId)
}

export async function setCollectionCountsAsIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, countsAs] = z.tuple([textArg, textArg, z.array(entryIdSchema).max(MAX_COUNTS_AS)]).parse(args)
  await moveHeartsToFavourites(ctx, userId)
  const current = await ctx.db.collection.key.find(JSON.stringify([userId, entryId]))
  if (!current) throw new SenderError('Add this datasheet to your collection before choosing what else its models can be')
  const links = countsAsList(entryId, countsAs)
  await ctx.db.collection.key.update({ ...current, countsAs: links.length ? links : undefined })
  await touchCollection(ctx, userId)
}

export async function setCollectionWantedIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, wanted, at] = z
    .tuple([textArg, textArg, z.number().int().min(0).max(MAX_COLLECTION_MODELS), timestampArg])
    .parse(args)
  const key = JSON.stringify([userId, entryId])
  const current = await ctx.db.collectionWishes.key.find(key)
  if (!wanted) {
    if (!(await ctx.db.collectionWishes.key.delete(key))) return
  } else if (current) await ctx.db.collectionWishes.key.update({ ...current, wanted })
  else await ctx.db.collectionWishes.insert({ key, userId, entryId, wanted, at })
  await touchCollection(ctx, userId)
}

/** Moves wanted models onto the shelf in one write, from the counts saved now, so a refused move changes neither list. */
export async function moveCollectionWishesIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, models, at] = z
    .tuple([textArg, textArg, z.number().int().min(1).max(MAX_COLLECTION_MODELS), timestampArg])
    .parse(args)
  await moveHeartsToFavourites(ctx, userId)
  const key = JSON.stringify([userId, entryId])
  const shelf = await ctx.db.collection.key.find(key)
  const wish = await ctx.db.collectionWishes.key.find(key)
  const moved = wishMove({ onShelf: shelf?.models ?? 0, wanted: wish?.wanted ?? 0 }, models)
  if ('refusal' in moved) throw new SenderError(moved.refusal)
  // More models never lower the built or painted counts they bound.
  if (shelf) await ctx.db.collection.key.update({ ...shelf, models: moved.onShelf })
  else
    await ctx.db.collection.insert({
      key,
      userId,
      entryId,
      at,
      models: moved.onShelf,
    })
  if (wish && moved.wanted) await ctx.db.collectionWishes.key.update({ ...wish, wanted: moved.wanted })
  else await ctx.db.collectionWishes.key.delete(key)
  await touchCollection(ctx, userId)
}

export async function addFavouriteFactionIn(ctx: Context, args: unknown[]) {
  const [userId, catalogueId, at] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  const key = JSON.stringify([userId, catalogueId])
  if (!(await ctx.db.favouriteFactions.key.find(key))) {
    await ctx.db.favouriteFactions.insert({ key, userId, catalogueId, at })
    await touchProduct(ctx, userId, 'favourites')
  }
}

/**
 * The faction IDs the index serves beside the default rules (`previewFactionIds`), passed in because a procedure has no faction
 * index.
 */
const previewsArg = z.array(textArg).max(1_000)

export async function removeFavouriteFactionIn(ctx: Context, args: unknown[]) {
  const [userId, catalogueId, previews] = z.tuple([textArg, textArg, previewsArg]).parse(args)
  // Every row the player sees as this favourite (`preferenceIds`), whatever ID saved it.
  const read = storedFactionRead(previews)
  const removed = read(catalogueId)
  const rows = (await ctx.db.favouriteFactions.userId.filter(userId)).filter(
    (row) => row.catalogueId === catalogueId || read(row.catalogueId) === removed,
  )
  for (const row of rows) await ctx.db.favouriteFactions.key.delete(row.key)
  if (rows.length) await touchProduct(ctx, userId, 'favourites')
}

export async function addFavouriteDatasheetIn(ctx: Context, args: unknown[]) {
  const [userId, entryId, at] = z.tuple([textArg, textArg, timestampArg]).parse(args)
  const key = JSON.stringify([userId, entryId])
  if (!(await ctx.db.favouriteDatasheets.key.find(key))) {
    await ctx.db.favouriteDatasheets.insert({ key, userId, entryId, at })
    await touchProduct(ctx, userId, 'favourites')
  }
}

export async function removeFavouriteDatasheetIn(ctx: Context, args: unknown[]) {
  const [userId, entryId] = z.tuple([textArg, textArg]).parse(args)
  if (await ctx.db.favouriteDatasheets.key.delete(JSON.stringify([userId, entryId]))) await touchProduct(ctx, userId, 'favourites')
}

export async function recentMatchupsOf(ctx: Context, userId: string) {
  return (await ctx.db.recentMatchups.userId.filter(userId)).sort((a, b) => Number(b.at - a.at))
}

async function samePairingRows(ctx: Context, userId: string, pairing: string, previews: readonly string[]) {
  const key = JSON.stringify([userId, pairing])
  const family = pairingFamily(pairing, previews)
  return (await ctx.db.recentMatchups.userId.filter(userId)).filter((row) => {
    const stored = simulatorPairing(row.shared)
    return row.key === key || (stored !== null && pairingFamily(stored, previews) === family)
  })
}

export async function rememberMatchupIn(ctx: Context, args: unknown[]) {
  const { shape } = recentMatchupSchema
  const [userId, pairing, shared, attacker, defender, at, previews] = z
    .tuple([idInput, matchupPairingSchema, shape.shared, shape.attacker, shape.defender, timestampArg, previewsArg])
    .parse(args)
  const key = JSON.stringify([userId, pairing])
  const row = { key, userId, shared, attacker, defender, at }
  // A pairing saved under other IDs it reads as gives way to this one, so it takes no second slot and trims no other pairing.
  for (const same of await samePairingRows(ctx, userId, pairing, previews))
    if (same.key !== key) await ctx.db.recentMatchups.key.delete(same.key)
  await ctx.db.recentMatchups.key.upsert(row)
  for (const old of (await recentMatchupsOf(ctx, userId)).slice(RECENT_MATCHUP_LIMIT)) await ctx.db.recentMatchups.key.delete(old.key)
  await touchProduct(ctx, userId, 'simulator')
}

export async function forgetMatchupIn(ctx: Context, args: unknown[]) {
  const [userId, pairing, previews] = z.tuple([idInput, matchupPairingSchema, previewsArg]).parse(args)
  const rows = await samePairingRows(ctx, userId, pairing, previews)
  for (const row of rows) await ctx.db.recentMatchups.key.delete(row.key)
  const removed = rows.length > 0
  if (removed) await touchProduct(ctx, userId, 'simulator')
  return { removed }
}

export async function addFavouriteDetachmentIn(ctx: Context, args: unknown[]) {
  const [userId, catalogueId, detachmentId, at] = z.tuple([textArg, textArg, textArg, timestampArg]).parse(args)
  const key = JSON.stringify([userId, catalogueId, detachmentId])
  if (!(await ctx.db.favouriteDetachments.key.find(key))) {
    await ctx.db.favouriteDetachments.insert({ key, userId, catalogueId, detachmentId, at })
    await touchProduct(ctx, userId, 'favourites')
  }
}

export async function removeFavouriteDetachmentIn(ctx: Context, args: unknown[]) {
  const [userId, catalogueId, detachmentId, previews] = z.tuple([textArg, textArg, textArg, previewsArg]).parse(args)
  const faction = storedFactionRead(previews)
  const removed = { catalogueId: faction(catalogueId), detachmentId: favouriteDetachmentFamily(catalogueId, detachmentId).detachmentId }
  const rows = (await ctx.db.favouriteDetachments.userId.filter(userId)).filter(
    (row) =>
      faction(row.catalogueId) === removed.catalogueId &&
      favouriteDetachmentFamily(row.catalogueId, row.detachmentId).detachmentId === removed.detachmentId,
  )
  for (const row of rows) await ctx.db.favouriteDetachments.key.delete(row.key)
  if (rows.length) await touchProduct(ctx, userId, 'favourites')
}

export async function setPushEnabledIn(tx: Context, args: unknown[]) {
  const [userId, enabled, now] = z.tuple([textArg, z.boolean(), timestampArg]).parse(args)
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  await tx.db.pushPreferences.userId.upsert({ userId, enabled, at: now })
  await touchProduct(tx, userId, 'settings')
  return enabled
}

const rosterGroups = async (tx: Context, userId: string) =>
  new Map((await tx.db.rosterHeaders.userId.filter(userId)).map((row) => [row.id, row.baseRosterId ?? row.id]))

/** A player with no tags row yet reads tags from the folders saved before tags, until their first change writes the row. */
export const storedRosterTags = async (tx: Context, userId: string, groups?: ReadonlySet<string>) => {
  const row = await tx.db.rosterTags.userId.find(userId)
  const folders = row ? undefined : await tx.db.rosterFolders.userId.find(userId)
  const tags = row ? rosterTagsSchema.parse(JSON.parse(row.tags)) : folders ? tagsFromFolders(JSON.parse(folders.folders)) : undefined
  // A player who never filed or tagged a list skips reading every roster.
  if (!tags) return NO_ROSTER_TAGS
  return liveRosterTags(tags, groups ?? new Set((await rosterGroups(tx, userId)).values()))
}

async function saveRosterTags(tx: Context, userId: string, tags: RosterTags, now: bigint) {
  const row = { userId, tags: productJson(tags), at: now }
  await tx.db.rosterTags.userId.upsert(row)
  await touchProduct(tx, userId, 'settings')
  return tags
}

/** Applies one tag change to what is saved now, so a change queued offline never replaces another device's tags. */
export async function changeRosterTagsIn(tx: Context, args: unknown[]) {
  const [userId, text, now] = z.tuple([textArg, z.string().max(20_000), timestampArg]).parse(args)
  if (!validId(userId)) throw new SenderError('Invalid roster tags')
  const decoded = decodePayload(rosterTagChangeSchema, text, 'Invalid roster tags')
  const groupOf = await rosterGroups(tx, userId)
  const groups = new Set(groupOf.values())
  // A variant's id tags its group; a group's own key stays the key while its variants outlive the base they were made from.
  const change = 'rosterIds' in decoded ? { ...decoded, rosterIds: decoded.rosterIds.map((id) => groupOf.get(id) ?? id) } : decoded
  if ('rosterIds' in change && change.rosterIds.some((id) => !groups.has(id))) {
    throw new SenderError('That roster is not yours, or was deleted.')
  }
  // The stored tags are on live groups only, and every target is one, so the change can name no deleted list.
  const next = changedRosterTags(await storedRosterTags(tx, userId, groups), change)
  if (!next) throw new SenderError('That tag change would pass the tag limits, or merge a renamed tag into another unasked.')
  return saveRosterTags(tx, userId, next, now)
}

/** A list taken out of its variant group keeps the group's tags, and so do the variants left behind when the base leaves. */
export async function keepVariantsTagged(tx: Context, userId: string, group: string, rosterIds: readonly string[], now: bigint) {
  const tags = await storedRosterTags(tx, userId)
  const names = tagsOn(tags, group)
  if (!names.length) return
  const tagged = new Map(Object.entries(tags.tagged))
  for (const rosterId of rosterIds) tagged.set(rosterId, [...names])
  await saveRosterTags(tx, userId, { tagged: Object.fromEntries(tagged) }, now)
}

export async function setPlayerDefaultsIn(tx: Context, args: unknown[]) {
  const [userId, rosterVisibility, battleSize, now] = z
    .tuple([textArg, textArg, z.number().int().nonnegative().max(4_294_967_295), timestampArg])
    .parse(args)
  if (!validId(userId) || !isPlayerDefaults({ rosterVisibility, battleSize })) throw new SenderError('Invalid player defaults')
  const row = { userId, rosterVisibility, battleSize, at: now }
  await tx.db.playerDefaults.userId.upsert(row)
  await touchProduct(tx, userId, 'settings')
  return { rosterVisibility: row.rosterVisibility, battleSize: row.battleSize }
}
