import { count, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { detachmentIds } from '../../../core/savedRoster'
import { pointsBudgetError, pointsSpent, POINTS_BUDGET_MAX, POINTS_BUDGET_MIN, type FormatRuleId, type Roster } from '../../../core/battle'
import {
  matchesSealedRoster,
  parseSealedEventAllowances,
  requiredSealedEventRosterLimit,
  SEALED_EVENT_ADMISSIONS,
  SEALED_EVENT_MEMBER_MAX,
  SEALED_EVENT_MEMBER_MIN,
  SEALED_EVENT_VISIBILITIES,
  sealedEventAllowanceRefusal,
  sealedEventAllowancesSchema,
  sealedEventEntryPoints,
  sealedEventRevealChecklist,
  sealedEventSealingClosed,
  sealedEventSeatRefusal,
  sealedEventSharesPoints,
  sealedEventTeams,
  sealedEventWarlordValid,
  sealedEventWarlordWaived,
  type SealedEventEntryStatus,
  eventTableSides,
} from '../../../core/sealedEvent'
import { clockLimitMinutes, parseRosterSnapshot, rosterPickSchema, rosterSnapshotOrNull } from '../../../core/commands'
import { LEAGUE_LISTS_MAX } from '../../../core/leagueElimination'
import { SWISS_ROUNDS_MAX } from '../../../core/swiss'
import { squadRuleSchema, squadTables } from '../../../core/squad'
import {
  GROUP_ADMIN_MAX,
  GROUP_DESCRIPTION_MAX_LENGTH,
  GROUP_MEMBER_MAX,
  GROUP_NAME_MAX_LENGTH,
  hiddenListGameOpen,
  isGroupOrganizer,
  type GroupMemberStatus,
  type GroupRole,
} from '../../../core/group'
import {
  GROUP_LEAGUE_PLAYERS_MAX,
  GROUP_LEAGUE_PLAYERS_MIN,
  GROUP_LEAGUE_SEED_MAX,
  leagueDeadlineReminderDue,
  leagueDraw,
  leagueComplete,
  leagueFixtureStatus,
  leagueFixtureUnfinished,
  leagueRoundOrderHolds,
} from '../../../core/groupLeague'
import { groupBy } from '../../../core/collections'
import { TABLE_SHAPES, type TableShape } from '../../../core/tableShape'
import { SenderError, t, type Context, type RowOf, type SealedEntryHeader, procedure, readProcedure } from '../runtime'
import type * as schema from '../../../db/schema'
import { sealedEventEntries } from '../../../db/schema'
import {
  eliminationStanding,
  groupOrganizerIds,
  pairEliminationRound,
  pickLeagueList,
  startEliminationRound,
  acceptedFriendIds,
  answeredInSealedEvent,
  battleIdsByGroup,
  battleSummary,
  byJoined,
  decodePayload,
  deleteGroup,
  droppedFrom,
  endLeague,
  eventTitle,
  finishesOf,
  fixClocks,
  gamePastAt,
  gamesPastAt,
  groupBattlesRevision,
  hiddenListGameHosts,
  hostOfEvent,
  hostOrganizerIds,
  hostsOf,
  hostToken,
  idInput,
  isGroupMember,
  leagueDeadlines,
  leagueGameHosts,
  leagueGameViews,
  leaguePlayerKey,
  leaguePlayers,
  leagueRecord,
  leagueRounds,
  leaveHiddenListGames,
  leaveLeague,
  MAX_ID_LENGTH,
  namedHost,
  ownedRoster,
  pastHiddenListGame,
  playedPairs,
  resolveGroupRequests,
  safeNumber,
  sealedEventCommandIn,
  sealedEventEntriesFor,
  sealedEventPlayerIds,
  textArg,
  groupMemberKey,
  touchEvent,
  touchGroup,
  touchProduct,
  touchPublic,
  tournamentAdminIds,
  unfinishedPlayers,
  validId,
  type EventHost,
  type GroupRow,
  type LeagueRow,
  type SealedEventRow,
} from '.'

export async function roundPairings(ctx: Context, eventId: string) {
  return (await ctx.db.roundPairings.eventId.filter(eventId)).sort((a, b) => a.round - b.round || a.table - b.table)
}

async function squadMatchRows(ctx: Context, eventId: string) {
  return (await ctx.db.squadMatches.eventId.filter(eventId)).sort((a, b) => a.round - b.round || a.table - b.table)
}

export const eventEntry = (ctx: Context, eventId: string, userId: string) =>
  ctx.db.sealedEventEntries.key.find(JSON.stringify([eventId, userId]))

export async function latestSwissRound(ctx: Context, event: SealedEventRow) {
  const rows = event.teamSize === undefined ? await roundPairings(ctx, event.id) : await squadMatchRows(ctx, event.id)
  return Math.max(0, ...rows.map((row) => row.round))
}

/** Players are in the order they joined; only an accepted entrant plays for a team. */
export async function squadMembers(ctx: Context, eventId: string) {
  const entries = await sealedEventEntriesFor(ctx, eventId)
  return new Map((await ctx.db.eventSquads.eventId.filter(eventId)).map((squad) => [squad.id, squadPlayers(entries, squad.id)]))
}

const squadPlayers = (entries: readonly SealedEntryHeader[], squadId: string) =>
  entries.filter((entry) => entry.status === 'accepted' && entry.squadId === squadId).map((entry) => entry.userId)

/** Takes an entrant off their team; a team nobody plays for any more is gone, so its name is free again. */
export async function leaveSquad(ctx: Context, entry: SealedEventEntryRow) {
  if (entry.squadId === undefined) return entry
  const left = { ...entry, squadId: undefined }
  await ctx.db.sealedEventEntries.key.update(left)
  if (!(await squadMembers(ctx, entry.eventId)).get(entry.squadId)?.length) await ctx.db.eventSquads.id.delete(entry.squadId)
  return left
}

export async function squadPickRows(ctx: Context, eventId: string, at?: { round: number; table: number }) {
  return (await ctx.db.squadPicks.eventId.filter(eventId))
    .filter((row) => !at || (row.round === at.round && row.table === at.table))
    .map((row) => ({ ...row, userIds: z.array(z.string()).parse(JSON.parse(row.userIds)) }))
}

/** A bye has no games to pair. */
export async function squadRoundPaired(ctx: Context, event: SealedEventRow & { teamSize: number }, round: number) {
  return meetingsPaired(await squadMatchRows(ctx, event.id), await roundPairings(ctx, event.id), event.teamSize, round)
}

function meetingsPaired(
  matches: readonly RowOf<typeof schema.squadMatches>[],
  pairings: readonly RowOf<typeof schema.roundPairings>[],
  teamSize: number,
  round: number,
) {
  const tables = new Set(pairings.filter((pairing) => pairing.round === round).map((pairing) => pairing.table))
  return matches.every((match) => match.round !== round || match.bId === undefined || tables.has(squadTables(match.table, teamSize).first))
}

export async function clearSquads(ctx: Context, eventId: string) {
  await ctx.db.eventSquads.eventId.delete(eventId)
  await ctx.db.squadMatches.eventId.delete(eventId)
  await ctx.db.squadPicks.eventId.delete(eventId)
}

/** A bye is done as soon as it is paired; a table once its battle has ended or a player at it has dropped. */
export async function pairingFinished(
  ctx: Context,
  pairing: { eventId: string; aId: string; bId: string | undefined; battleId: string | undefined },
) {
  if (
    pairing.bId === undefined ||
    (await droppedFrom(ctx, pairing.eventId, pairing.aId)) ||
    (await droppedFrom(ctx, pairing.eventId, pairing.bId))
  )
    return true
  if (pairing.battleId === undefined || !(await ctx.db.battles.id.find(pairing.battleId))) return false
  return (await finishedAt(ctx, pairing.battleId)) !== null
}

/** Maps each finished Swiss event to when its last battle ended, 0 with none played; an unfinished one is left out. */
async function swissEnds(ctx: Context, events: readonly SealedEventRow[]) {
  const swiss = events.filter((event) => event.rounds !== undefined)
  const ids = swiss.map((event) => event.id)
  const [allPairings, allMatches, entrants] = await Promise.all([
    ctx.db.roundPairings.eventId.filterAny(ids),
    ctx.db.squadMatches.eventId.filterAny(swiss.flatMap((event) => (event.teamSize === undefined ? [] : [event.id]))),
    ctx.db.sealedEntryHeaders.eventId.filterAny(ids),
  ])
  const pairingsOf = groupBy(allPairings, (pairing) => pairing.eventId)
  const matchesOf = groupBy(allMatches, (match) => match.eventId)
  // Only an event with its final round paired can be over, so no other has its battles read.
  const paired = swiss.filter(({ id, rounds, teamSize }) => {
    const pairings = pairingsOf.get(id) ?? []
    const matches = matchesOf.get(id) ?? []
    if (Math.max(0, ...(teamSize === undefined ? pairings : matches).map((row) => row.round)) !== rounds) return false
    return teamSize === undefined || meetingsPaired(matches, pairings, teamSize, rounds)
  })
  const dropped = new Set(entrants.flatMap((entry) => (entry.droppedAt === undefined ? [] : [entry.key])))
  const hasDropped = (eventId: string, userId: string) => dropped.has(JSON.stringify([eventId, userId]))
  const finishes = await finishesOf(
    ctx,
    paired.flatMap(({ id }) => (pairingsOf.get(id) ?? []).flatMap((pairing) => pairing.battleId ?? [])),
  )
  const ends = new Map<string, number>()
  for (const { id } of paired) {
    const pairings = pairingsOf.get(id) ?? []
    const over = pairings.every(
      ({ aId, bId, battleId }) =>
        bId === undefined ||
        hasDropped(id, aId) ||
        hasDropped(id, bId) ||
        (battleId !== undefined && typeof finishes.get(battleId) === 'number'),
    )
    if (over) ends.set(id, Math.max(0, ...pairings.map(({ battleId }) => (battleId && finishes.get(battleId)) || 0)))
  }
  return ends
}

/**
 * A hidden-list game is on while open or a battle it started is still going, a Swiss tournament until it is over, and other
 * tournaments always.
 */
async function eventsOn(ctx: Context, hosts: readonly EventHost[]) {
  const ends = await swissEnds(
    ctx,
    hosts.flatMap((host) => (host.kind === 'tournament' ? [host.event] : [])),
  )
  const games = hosts.filter((host) => host.kind === 'group')
  const pastAt = await gamesPastAt(ctx, games)
  const now = safeNumber(ctx.now)
  const past = new Set(games.flatMap(({ event }) => (hiddenListGameOpen({ pastAt: pastAt.get(event.id) ?? null }, now) ? [] : [event.id])))
  const started = await ctx.db.eventBattles.eventId.filterAny([...past])
  const finishes = await finishesOf(
    ctx,
    started.map((row) => row.battleId),
  )
  const playing = new Set(started.flatMap((row) => (finishes.get(row.battleId) === null ? [row.eventId] : [])))
  return new Set(hosts.flatMap(({ event: { id } }) => (ends.has(id) || (past.has(id) && !playing.has(id)) ? [] : [id])))
}

function hostFields(host: EventHost, adminIds: string[]) {
  return {
    kind: host.kind,
    token: hostToken(host),
    tournament: host.kind === 'tournament' ? { ...host.tournament, adminIds } : null,
    group: host.kind === 'group' ? { token: host.group.token, name: host.group.name } : null,
    event: host.event,
  }
}

async function eventRecord(ctx: Context, host: EventHost, lists: boolean) {
  const { event } = host
  // Independent reads go out together, so the transaction's connection pipelines them instead of waiting on each.
  const [adminIds, organizerIds, entries, teams, teamWarlords, pairings, squads, matches, picks, battlefields, privateTo] =
    await Promise.all([
      host.kind === 'tournament' ? tournamentAdminIds(ctx, host.tournament.id) : [],
      hostOrganizerIds(ctx, host),
      lists
        ? sealedEventEntriesFor(ctx, event.id)
        : ctx.db.sealedEntryHeaders.eventId
            .filter(event.id)
            .then((rows) => rows.sort(byJoined).map((row) => ({ ...row, rosterSnapshot: undefined, startingPlan: undefined }))),
      ctx.db.sealedEventTeams.eventId.filter(event.id),
      ctx.db.sealedEventTeamWarlords.eventId.filter(event.id),
      roundPairings(ctx, event.id).then((rows) => pairingViews(ctx, rows)),
      ctx.db.eventSquads.eventId.filter(event.id),
      squadMatchRows(ctx, event.id),
      squadPickRows(ctx, event.id),
      ctx.db.eventBattlefields.eventId.filter(event.id),
      privateReaders(ctx, host),
    ])
  return {
    ...hostFields(host, adminIds),
    organizerIds,
    entries,
    teams: teams.map(({ teamId, disposition }) => ({ teamId, disposition })),
    teamWarlords: teamWarlords.map(({ teamId, userId }) => ({ teamId, userId })),
    pairings,
    squads: squads.map(({ id, name }) => ({ id, name, memberIds: squadPlayers(entries, id) })),
    squadMatches: matches.map((match) => ({
      round: match.round,
      table: match.table,
      aId: match.aId,
      bId: match.bId ?? null,
    })),
    // Every pick, chosen or revealed: the server shows a team its own and everyone only what both teams have revealed.
    squadPicks: picks.map(({ key: _key, eventId: _eventId, ...pick }) => pick),
    battlefields: battlefields.map((row) => ({
      round: row.round,
      table: row.table,
      patternId: row.patternId,
      terrainLayoutId: row.terrainLayoutId,
    })),
    privateTo,
  }
}

/**
 * Only a private group's accepted members read its game, since a public battle names the game it was played in; null when anyone
 * may read.
 */
export async function privateReaders(ctx: Context, host: EventHost) {
  if (host.kind !== 'group' || host.group.visibility !== 'private') return null
  return (await ctx.db.groupMembers.groupId.filter(host.group.id))
    .filter((member) => member.status === 'accepted')
    .map((member) => member.userId)
}

export async function pairingViews(ctx: Context, pairings: readonly RowOf<typeof schema.roundPairings>[]) {
  const battles = await ctx.db.battles.id.filterAny(pairings.flatMap((pairing) => pairing.battleId ?? []))
  const tokens = new Map(battles.map((battle) => [battle.id, battle.token]))
  return pairings.map((pairing) => ({
    key: pairing.key,
    round: pairing.round,
    table: pairing.table,
    aId: pairing.aId,
    bId: pairing.bId ?? null,
    battleToken: (pairing.battleId && tokens.get(pairing.battleId)) || null,
    // Both or neither, so no reader learns one player's list while the other is still choosing.
    lists: pairing.aList === undefined || pairing.bList === undefined ? null : ([pairing.aList, pairing.bList] as const),
  }))
}

/** Without `lists`, every entry reads as if it had sealed none, for a reader of the event's tables alone. */
export const sealedEventByToken = readProcedure(
  { token: t.string(), eventToken: t.string(), lists: t.bool() },
  async (tx, { token, eventToken, lists }) => {
    if (token.length > MAX_ID_LENGTH || eventToken.length > MAX_ID_LENGTH) throw new SenderError('Invalid sealed event token')
    const host = await namedHost(tx, token, eventToken)
    return host ? await eventRecord(tx, host, lists) : null
  },
)

/**
 * Where an old link lands, tried in this order: the event its `?event=` names, a tournament, a group (once a league), a
 * hidden-list game.
 */
export const sealedEventAddress = readProcedure({ token: t.string(), eventToken: t.string() }, async (tx, { token, eventToken }) => {
  if (token.length > MAX_ID_LENGTH || eventToken.length > MAX_ID_LENGTH) throw new SenderError('Invalid sealed event token')
  const address = (host: EventHost | undefined) =>
    host?.kind === 'tournament'
      ? { kind: 'tournament', token: host.tournament.token }
      : host?.game.leagueId !== undefined
        ? { kind: 'league', groupToken: host.group.token }
        : host
          ? { kind: 'hidden-list-game', groupToken: host.group.token, token: host.event.token }
          : null
  const named = eventToken ? await tx.db.sealedEvents.token.find(eventToken) : undefined
  if (named) return address(await hostOfEvent(tx, named))
  const tournament = await tx.db.tournaments.token.find(token)
  if (tournament) return { kind: 'tournament', token }
  const group = await tx.db.groups.token.find(token)
  if (group) return { kind: 'group', groupToken: group.token }
  const event = await tx.db.sealedEvents.token.find(token)
  return event ? address(await hostOfEvent(tx, event)) : null
})

/** Tournaments a player owns, helps run or entered, and the hidden-list games they entered or whose group they help run. */
async function personalEventIds(ctx: Context, userId: string) {
  const [owned, adminOf, entered, memberships] = await Promise.all([
    ctx.db.tournaments.ownerId.filter(userId),
    ctx.db.tournamentAdmins.userId.filter(userId),
    ctx.db.sealedEntryHeaders.userId.filter(userId),
    ctx.db.groupMembers.userId.filter(userId),
  ])
  const [helped, groups] = await Promise.all([
    ctx.db.tournaments.id.filterAny(adminOf.map((row) => row.tournamentId)),
    ctx.db.groups.id.filterAny(memberships.map((member) => member.groupId)),
  ])
  const organized = groups.filter((group) =>
    isGroupOrganizer(group, memberships.filter((row) => row.groupId === group.id).map(memberOf), userId),
  )
  const games = await ctx.db.hiddenListGames.groupId.filterAny(organized.map((group) => group.id))
  const ids = new Set([...owned, ...helped, ...entered, ...games].map((row) => row.eventId))
  // A league's sealed lists show on its group's league, not among events.
  for (const game of await ctx.db.hiddenListGames.eventId.filterAny([...ids])) if (game.leagueId !== undefined) ids.delete(game.eventId)
  return ids
}

export async function finishedAt(ctx: Context, battleId: string) {
  const at = (await battleSummary(ctx, battleId)).finishedAt
  return at === undefined ? null : safeNumber(at)
}

export async function hasBegun(ctx: Context, battleId: string) {
  return (await battleSummary(ctx, battleId)).begun
}

const allFinished = (finishes: readonly (number | null)[]) =>
  finishes.length && finishes.every((at) => at !== null) ? Math.max(...(finishes as number[])) : null

/** Reads each kind of row for everything the player has at once, since an active player has hundreds. */
export const achievementFactsByUser = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  if (!validId(userId)) throw new SenderError('Invalid user ID')
  const { db } = tx
  const seats = await db.battleUsers.userId.filter(userId)
  const seatIds = seats.map((seat) => seat.battleId)
  const [imported, tagged, started, tournaments, owned, leagues, photos, rosters, collection, liked, entries, matchups] = await Promise.all(
    [
      db.battleImports.battleId.filterAny(seatIds),
      db.groupBattles.battleId.filterAny(seatIds),
      db.eventBattles.battleId.filterAny(seatIds),
      tournamentFacts(tx, userId),
      db.groups.ownerId.filter(userId),
      memberLeagues(tx, userId),
      db.collectionPhotos.userId.filter(userId),
      db.rosterHeaders.userId.filter(userId),
      db.collection.userId.filter(userId),
      db.collectionPhotoLikes.userId.filter(userId),
      db.sealedEntryHeaders.userId.filter(userId),
      db.recentMatchups.userId.filter(userId),
    ],
  )
  const importedIds = new Set(imported.map((row) => row.battleId))
  // A copied battle's seats are claimed by whoever links the source account, so nobody was recruited there.
  const hosted = seats.filter((seat) => seat.claimedSeat === undefined && !importedIds.has(seat.battleId))
  const ownedIds = owned.map((group) => group.id)
  const shown = photos.filter((row) => row.review !== 'held')
  const [seated, games, ownedMembers, ownedBattles, likes, likedPhotos, lent] = await Promise.all([
    db.battleUsers.battleId.filterAny(hosted.map((seat) => seat.battleId)),
    db.hiddenListGames.eventId.filterAny(started.map((row) => row.eventId)),
    db.groupMembers.groupId.filterAny(ownedIds),
    battleIdsByGroup(tx, ownedIds),
    db.collectionPhotoLikes.photoId.filterAny(shown.map((photo) => photo.photoId)),
    db.collectionPhotos.photoId.filterAny(liked.map((like) => like.photoId)),
    db.rosterLoans.rosterId.filterAny(rosters.map((roster) => roster.id)),
  ])
  const claims = seated.filter((seat) => seat.userId !== userId && seat.claimedSeat !== undefined)
  const [recruited, finishes] = await Promise.all([
    db.battles.id.filterAny(claims.map((seat) => seat.battleId)),
    finishesOf(tx, [
      ...seatIds,
      ...Array.from(ownedBattles.values()).flat(),
      ...leagues.flatMap(({ pairings }) => pairings.flatMap((pairing) => pairing.battleId ?? [])),
    ]),
  ])
  const finished = (battleIds: readonly string[]) => battleIds.flatMap((battleId) => finishes.get(battleId) ?? [])
  const startedAt = new Map(recruited.map((battle) => [battle.id, safeNumber(battle.createdAt)]))
  const gameIds = new Set(games.map((game) => game.eventId))
  const groupBattles = new Set([...tagged, ...started.filter((row) => gameIds.has(row.eventId))].map((row) => row.battleId))
  const members = groupBy(ownedMembers, (row) => row.groupId)
  const likesOf = groupBy(likes, (like) => like.photoId)
  const ownPhotos = new Set(likedPhotos.flatMap((photo) => (photo.userId === userId ? [photo.photoId] : [])))
  const [wishes, asked, answered, reminders, loadouts, factions, detachments, datasheets, devices] = await Promise.all([
    db.collectionWishes.userId.filter(userId),
    db.friendships.requesterId.filter(userId),
    db.friendships.addresseeId.filter(userId),
    db.abilityReminders.userId.filter(userId),
    db.unitLoadouts.userId.filter(userId),
    db.favouriteFactions.userId.filter(userId),
    db.favouriteDetachments.userId.filter(userId),
    db.favouriteDatasheets.userId.filter(userId),
    db.pushTokens.userId.filter(userId),
  ])
  return {
    recruits: claims.flatMap((claim) => {
      const at = finishes.get(claim.battleId)
      return typeof at === 'number' ? [{ userId: claim.userId, startedAt: startedAt.get(claim.battleId)!, at }] : []
    }),
    tournaments,
    groups: owned.map((group) => ({
      members: (members.get(group.id) ?? []).flatMap((row) => (row.status === 'accepted' ? [safeNumber(row.joinedAt)] : [])),
      battles: finished(ownedBattles.get(group.id)!),
    })),
    photos: shown.map((photo) => ({
      at: safeNumber(photo.at),
      likes: (likesOf.get(photo.photoId) ?? []).flatMap((like) => (like.userId === userId ? [] : [safeNumber(like.at)])),
    })),
    groupBattles: finished(seatIds.filter((battleId) => groupBattles.has(battleId))),
    imports: finished(seatIds.filter((battleId) => importedIds.has(battleId))),
    leagues: leagues.flatMap(({ playing, pairings, withdrawn }) =>
      playing
        ? (leagueEnd(
            pairings.filter((pairing) => pairing.aId === userId || pairing.bId === userId),
            withdrawn,
            finishes,
          ) ?? [])
        : [],
    ),
    leaguesRun: leagues.flatMap(({ organizes, pairings, withdrawn }) =>
      organizes ? (leagueEnd(pairings, withdrawn, finishes) ?? []) : [],
    ),
    seals: entries.flatMap((entry) => (entry.submittedAt === undefined ? [] : [safeNumber(entry.submittedAt)])),
    published: rosters.flatMap((roster) => (roster.visibility === 'public' ? [safeNumber(roster.createdAt)] : [])),
    collected: collection.map((row) => safeNumber(row.at)),
    painted: collection.reduce((sum, row) => sum + (row.painted ?? 0), 0),
    wishes: wishes.map((row) => safeNumber(row.at)),
    rosters: rosters.map((roster) => safeNumber(roster.createdAt)),
    loans: lent.map((loan) => safeNumber(loan.lentAt)),
    friends: [...asked, ...answered].flatMap((row) => (row.acceptedAt === undefined ? [] : [safeNumber(row.acceptedAt)])),
    likesGiven: liked.flatMap((like) => (ownPhotos.has(like.photoId) ? [] : [safeNumber(like.at)])),
    simulations: matchups.map((row) => safeNumber(row.at)),
    reminders: reminders.map((row) => safeNumber(row.updatedAt)),
    loadouts: loadouts.map((row) => safeNumber(row.createdAt)),
    favourites: [...factions, ...detachments, ...datasheets].map((row) => safeNumber(row.at)),
    app: devices.map((row) => safeNumber(row.createdAt)),
  }
})

async function tournamentFacts(ctx: Context, userId: string) {
  const ids = [...(await personalEventIds(ctx, userId))]
  const [events, tournaments] = await Promise.all([ctx.db.sealedEvents.id.filterAny(ids), ctx.db.tournaments.eventId.filterAny(ids)])
  const eventsById = new Map(events.map((event) => [event.id, event]))
  const ends = await swissEnds(
    ctx,
    tournaments.flatMap((tournament) => eventsById.get(tournament.eventId) ?? []),
  )
  const over = tournaments.filter((tournament) => ends.has(tournament.eventId))
  const [entries, admins] = await Promise.all([
    ctx.db.sealedEntryHeaders.eventId.filterAny(over.map((tournament) => tournament.eventId)),
    ctx.db.tournamentAdmins.tournamentId.filterAny(over.map((tournament) => tournament.id)),
  ])
  return over.map((tournament) => {
    const event = eventsById.get(tournament.eventId)!
    const entrants = entries.filter((entry) => entry.eventId === event.id && entry.status === 'accepted')
    const own = entrants.find((entry) => entry.userId === userId)
    return {
      token: tournament.token,
      eventToken: event.token,
      entrants: entrants.length,
      finishedAt: Math.max(safeNumber(event.revealedAt ?? event.createdAt), ends.get(event.id)!),
      organised: tournament.ownerId === userId || admins.some((admin) => admin.tournamentId === tournament.id && admin.userId === userId),
      played: own !== undefined && own.droppedAt === undefined,
    }
  })
}

async function memberLeagues(ctx: Context, userId: string) {
  const memberships = (await ctx.db.groupMembers.userId.filter(userId)).filter((member) => member.status === 'accepted')
  const groupIds = memberships.map((member) => member.groupId)
  const [groups, all] = await Promise.all([ctx.db.groups.id.filterAny(groupIds), ctx.db.groupLeagues.groupId.filterAny(groupIds)])
  const published = []
  for (const league of all) {
    if (league.publishedAt === undefined) continue
    // Every game of a list elimination league can be finished with more rounds to pair, so it counts only once somebody has won.
    if (league.listsEach === undefined || (await eliminationStanding(ctx, league)).complete) published.push(league)
  }
  const leagueIds = published.map((league) => league.id)
  const [players, fixtures] = await Promise.all([
    ctx.db.groupLeaguePlayers.leagueId.filterAny(leagueIds),
    ctx.db.roundPairings.eventId.filterAny(leagueIds),
  ])
  return published.flatMap((league) => {
    const group = groups.find((row) => row.id === league.groupId)
    if (!group) return []
    const inLeague = players.filter((player) => player.leagueId === league.id)
    return [
      {
        pairings: fixtures.filter((pairing) => pairing.eventId === league.id),
        withdrawn: new Set(inLeague.flatMap((player) => (player.withdrawn ? [player.userId] : []))),
        playing: inLeague.some((player) => player.userId === userId && !player.withdrawn),
        organizes: isGroupOrganizer(group, memberships.filter((row) => row.groupId === group.id).map(memberOf), userId),
      },
    ]
  })
}

/** Null while a fixture is unplayed or when all are byes or withdrawn from, since nothing but those is no league played. */
function leagueEnd(
  pairings: readonly RowOf<typeof schema.roundPairings>[],
  withdrawn: ReadonlySet<string>,
  finishes: ReadonlyMap<string, number | null>,
) {
  const ends = pairings.map(({ aId, bId, battleId }) =>
    bId === undefined || withdrawn.has(aId) || withdrawn.has(bId) ? 0 : battleId === undefined ? null : (finishes.get(battleId) ?? null),
  )
  return allFinished(ends) || null
}

/** The player's own events come first, then the newest. */
export const sealedEventsVisibleTo = readProcedure({ userId: t.string(), limit: t.u32() }, async (tx, { userId, limit }) => {
  if (userId.length > MAX_ID_LENGTH || limit < 1 || limit > 100) throw new SenderError('Invalid sealed event list')
  const [personal, groupIds] = userId
    ? await Promise.all([personalEventIds(tx, userId), memberGroupIds(tx, userId)])
    : [new Set<string>(), new Set<string>()]
  const all = await tx.db.tournaments.iter()
  if (all.length > 100_000) throw new SenderError('Sealed event list is too large')
  const shown = all.filter((tournament) => tournament.visibility === 'public' || personal.has(tournament.eventId))
  const ids = new Set([...shown.map((tournament) => tournament.eventId), ...personal])
  const found = new Map((await tx.db.sealedEvents.id.filterAny([...ids])).map((event) => [event.id, event]))
  const hosts = [
    ...(
      await hostsOf(
        tx,
        [...ids].flatMap((id) => found.get(id) ?? []),
      )
    ).values(),
  ].filter((host) => listsEvent(host, personal, groupIds))
  hosts.sort((a, b) => Number(personal.has(b.event.id)) - Number(personal.has(a.event.id)) || Number(b.event.createdAt - a.event.createdAt))
  const listed = hosts.slice(0, limit)
  const listedIds = listed.map((host) => host.event.id)
  const [admins, entrants, own, pastAt] = await Promise.all([
    tx.db.tournamentAdmins.tournamentId.filterAny(listed.flatMap((host) => (host.kind === 'tournament' ? [host.tournament.id] : []))),
    // Counted in the database: every entrant's row holds the whole list they sealed.
    tx.sql
      .select({ eventId: sealedEventEntries.eventId, status: sealedEventEntries.status, entrants: count() })
      .from(sealedEventEntries)
      .where(inArray(sealedEventEntries.eventId, listedIds))
      .groupBy(sealedEventEntries.eventId, sealedEventEntries.status),
    tx.db.sealedEventEntries.key.filterAny(userId ? listedIds.map((id) => JSON.stringify([id, userId])) : []),
    gamesPastAt(
      tx,
      listed.filter((host) => host.kind === 'group'),
    ),
  ])
  return listed.map((host) => {
    const eventId = host.event.id
    const entered = (test: (status: string) => boolean) =>
      entrants.reduce((sum, row) => (row.eventId === eventId && test(row.status) ? sum + row.entrants : sum), 0)
    return {
      ...hostFields(
        host,
        admins.flatMap((row) => (host.kind === 'tournament' && row.tournamentId === host.tournament.id ? [row.userId] : [])),
      ),
      personal: personal.has(eventId),
      joined: entered(() => true),
      accepted: entered((status) => status === 'accepted'),
      occupied: entered((status) => status !== 'rejected'),
      ownEntry: own.find((entry) => entry.eventId === eventId) ?? null,
      pastAt: pastAt.get(eventId) ?? null,
    }
  })
})

export const sealedEntrySources = readProcedure({ userId: t.string() }, async (tx, { userId }) => {
  if (!validId(userId)) throw new SenderError('Invalid sealed entries')
  const sources = []
  for (const entry of await tx.db.sealedEventEntries.userId.filter(userId)) {
    const event = await tx.db.sealedEvents.id.find(entry.eventId)
    const host = event && (await hostOfEvent(tx, event))
    if (host && entry.rosterId) sources.push({ hostToken: hostToken(host), eventToken: host.event.token, rosterId: entry.rosterId })
  }
  return sources
})

export const outdatedSealedEventEntriesForRoster = readProcedure(
  { userId: t.string(), rosterId: t.string() },
  async (tx, { userId, rosterId }) => {
    if (!validId(userId) || !validId(rosterId)) throw new SenderError('Invalid roster lookup')
    const saved = await ownedRoster(tx, rosterId, userId)
    if (!saved) return []
    const prep = saved.prep ? (JSON.parse(saved.prep) as { remindersEnabled?: boolean }) : null
    const current = {
      name: saved.name,
      catalogueId: saved.catalogueId,
      detachmentIds: detachmentIds(saved.detachmentId),
      disposition: saved.disposition ?? null,
      limit: saved.limit,
      picks: rosterPickSchema.array().parse(JSON.parse(saved.picks)),
      waivedRules: JSON.parse(saved.waivedRules) as FormatRuleId[],
      remindersEnabled: prep?.remindersEnabled ?? true,
    }
    const matches = []
    let scanned = 0
    for (const entry of await tx.db.sealedEventEntries.userId.filter(userId)) {
      if (++scanned > 1_000) throw new SenderError('Too many sealed event entries')
      if (entry.rosterId !== rosterId || entry.status !== 'accepted' || entry.rosterSnapshot === undefined) continue
      const event = await tx.db.sealedEvents.id.find(entry.eventId)
      if (!event || event.revealedAt !== undefined) continue
      const sealed = rosterSnapshotOrNull(entry.rosterSnapshot)
      if (sealed && matchesSealedRoster(current, sealed)) continue
      const host = await hostOfEvent(tx, event)
      if (host)
        matches.push({
          token: hostToken(host),
          name: eventTitle(host),
          group: host.kind === 'group' ? { token: host.group.token } : null,
        })
    }
    return matches
  },
)

/** Entering a private group's game is not enough to list it, since `privateReaders` closes it to a player who has left. */
function listsEvent(host: EventHost, personal: ReadonlySet<string>, groupIds: ReadonlySet<string>) {
  if (host.kind === 'group') return host.group.visibility === 'public' || groupIds.has(host.group.id)
  return host.tournament.visibility === 'public' || personal.has(host.event.id)
}

async function memberGroupIds(ctx: Context, userId: string) {
  const memberships = await ctx.db.groupMembers.userId.filter(userId)
  return new Set(memberships.flatMap((member) => (member.status === 'accepted' ? [member.groupId] : [])))
}

const FRIEND_ROSTERS = 50

/** Friends' sealed lists from revealed events the viewer can list and that are still on, newest reveal first. */
export const friendSealedEventRosters = readProcedure({ viewerId: t.string() }, async (tx, { viewerId }) => {
  if (!validId(viewerId)) throw new SenderError('Invalid sealed event roster list')
  const [personal, friendIds, groupIds] = await Promise.all([
    personalEventIds(tx, viewerId),
    acceptedFriendIds(tx, viewerId),
    memberGroupIds(tx, viewerId),
  ])
  const entries = await tx.db.sealedEntryHeaders.userId.filterAny([...friendIds])
  if (entries.length > 10_000) throw new SenderError('Too many sealed event entries')
  const accepted = groupBy(
    entries.filter((entry) => entry.status === 'accepted'),
    (entry) => entry.userId,
  )
  const events = await tx.db.sealedEvents.id.filterAny([...new Set([...accepted.values()].flat().map((entry) => entry.eventId))])
  const hosts = await hostsOf(
    tx,
    events.filter((event) => event.revealedAt !== undefined),
  )
  const listed = [...hosts.values()].filter((host) => listsEvent(host, personal, groupIds))
  const on = await eventsOn(tx, listed)
  const shown = [...friendIds]
    .flatMap((friendId) => accepted.get(friendId) ?? [])
    .flatMap((entry) => {
      const host = on.has(entry.eventId) ? hosts.get(entry.eventId) : undefined
      return host ? [{ entry, host, revealedAt: host.event.revealedAt! }] : []
    })
    .sort((a, b) => Number(b.revealedAt - a.revealedAt))
  const rosters = []
  // The lists themselves are read last, only from revealed events, and only until enough of them name an army.
  for (let at = 0; at < shown.length && rosters.length < FRIEND_ROSTERS; at += FRIEND_ROSTERS) {
    const page = shown.slice(at, at + FRIEND_ROSTERS)
    const sealed = new Map(
      (await tx.db.sealedEventEntries.key.filterAny(page.map(({ entry }) => entry.key))).map((row) => [row.key, row.rosterSnapshot]),
    )
    for (const { entry, host, revealedAt } of page) {
      const catalogueId = rosterSnapshotOrNull(sealed.get(entry.key))?.built?.catalogueId
      if (!catalogueId) continue
      rosters.push({
        hostToken: hostToken(host),
        hostName: eventTitle(host),
        eventToken: host.event.token,
        userId: entry.userId,
        rosterName: entry.rosterName ?? '',
        catalogueId,
        revealedAt,
      })
    }
  }
  return rosters.slice(0, FRIEND_ROSTERS)
})

export const sealedEventBattleCandidates = readProcedure(
  { userId: t.string(), participantIds: t.array(t.string()) },
  async (tx, { userId, participantIds }) => {
    if (
      !validId(userId) ||
      participantIds.length < 2 ||
      participantIds.length > 4 ||
      new Set(participantIds).size !== participantIds.length
    )
      throw new SenderError('Invalid sealed event participants')
    const candidates = []
    for (const own of await tx.db.sealedEventEntries.userId.filter(userId)) {
      if (candidates.length >= 1_000) throw new SenderError('Too many sealed event candidates')
      if (own.status !== 'accepted' || own.rosterSnapshot === undefined) continue
      const event = await tx.db.sealedEvents.id.find(own.eventId)
      if (!event || event.revealedAt === undefined) continue
      const host = await hostOfEvent(tx, event)
      if (!host || (await pastHiddenListGame(tx, host))) continue
      // A player who left a group, public or private, no longer starts its games' battles, so `create-battle` would refuse them.
      if (host.kind === 'group' && !(await isGroupMember(tx, host.group.id, userId))) continue
      const participants = (await sealedEventEntriesFor(tx, event.id)).filter(
        (entry) => participantIds.includes(entry.userId) && entry.status === 'accepted' && entry.rosterSnapshot !== undefined,
      )
      if (participants.length !== participantIds.length) continue
      candidates.push({ token: hostToken(host), name: eventTitle(host), event, entries: participants })
    }
    candidates.sort((a, b) => Number(b.event.revealedAt! - a.event.revealedAt!))
    return candidates.slice(0, 50)
  },
)

export const sealedEventRosters = readProcedure(
  { token: t.string(), userId: t.string(), eventToken: t.string(), readerId: t.string() },
  async (tx, { token, userId, eventToken, readerId }) => {
    const host = await namedHost(tx, token, eventToken)
    if (!host || (await privateReaders(tx, host))?.includes(readerId) === false) return null
    const { event } = host
    const entry = await eventEntry(tx, event.id, userId)
    if (!entry || entry.status !== 'accepted' || entry.rosterSnapshot === undefined) return null
    const reader = readerId ? await eventEntry(tx, event.id, readerId) : undefined
    return { event, entry, reader: reader ?? null, planning: readerId === userId ? await startingPlanStanding(tx, host, entry) : null }
  },
)

export type SealedEventEntryRow = RowOf<typeof schema.sealedEventEntries>

export async function sealedEventRosterSharingState(tx: Context, event: SealedEventRow, userId: string) {
  if (event.revealedAt === undefined) return null
  const entry = await eventEntry(tx, event.id, userId)
  if (entry?.status !== 'accepted' || entry.rosterSnapshot === undefined || entry.submittedAt === undefined) return null
  const roster = entry.rosterId ? await tx.db.rosters.id.find(entry.rosterId) : null
  if (!roster || roster.userId !== userId) return null
  return {
    entry,
    roster,
    state: {
      submittedAt: safeNumber(entry.submittedAt),
      // An earlier answer still in the event table counts until the deploy's migration has moved it onto the roster.
      prompt: !roster.sharingDeclined && !(await answeredInSealedEvent(tx, roster)) && roster.visibility !== 'public',
      roster: {
        id: roster.id,
        name: roster.name || entry.rosterName || 'Your saved roster',
        visibility: roster.visibility,
        updatedAt: safeNumber(roster.updatedAt),
      },
    },
  }
}

export const sealedEventRosterSharing = readProcedure(
  { token: t.string(), eventToken: t.string(), userId: t.string() },
  async (tx, { token, eventToken, userId }) => {
    const event = (await namedHost(tx, token, eventToken))?.event
    return event ? (await sealedEventRosterSharingState(tx, event, userId))?.state : null
  },
)

/** Accepts waiting requests in `sealedEventEntriesFor` order, oldest first, until the event's places run out, returning who got in. */
export async function admitWaiting(
  ctx: Context,
  entries: SealedEventEntryRow[],
  playerLimit: number | null,
  include: (entry: SealedEventEntryRow) => boolean,
) {
  const accepted = entries.filter((entry) => entry.status === 'accepted').length
  const waiting = entries.filter((entry) => entry.status === 'pending' && include(entry))
  const places = playerLimit === null ? waiting.length : Math.max(0, playerLimit - accepted)
  const admitted: string[] = []
  for (const entry of waiting.slice(0, places)) {
    await ctx.db.sealedEventEntries.key.update({ ...entry, status: 'accepted' })
    admitted.push(entry.userId)
  }
  return admitted
}

export const UNSEALED = {
  rosterId: undefined,
  rosterName: undefined,
  rosterSnapshot: undefined,
  submittedAt: undefined,
  startingPlan: undefined,
}

/**
 * Whether a player may plan where their revealed list's units start, null once they may not. Each battle copies the plan as it starts, so
 * it stays open while they play on in the event; `in-battle` while one of those battles is unfinished.
 */
export async function startingPlanStanding(tx: Context, host: EventHost, entry: SealedEventEntryRow): Promise<'open' | 'in-battle' | null> {
  const { event } = host
  if (event.revealedAt === undefined || entry.status !== 'accepted' || entry.rosterSnapshot === undefined) return null
  if (entry.droppedAt !== undefined || (await pastHiddenListGame(tx, host)) || (await swissEnds(tx, [event])).has(event.id)) return null
  const leagueId = host.kind === 'group' ? host.game.leagueId : undefined
  if (host.kind === 'group' && !(await isGroupMember(tx, host.group.id, entry.userId))) return null
  if (host.kind === 'group' && leagueId !== undefined && !(await playsOnInLeague(tx, leagueId, entry.userId, host.game.leagueSlot)))
    return null
  const eventBattles = await tx.db.eventBattles.eventId.filter(leagueId ?? event.id)
  const seats = await tx.db.battleUsers.battleId.filterAny(eventBattles.map(({ battleId }) => battleId))
  const own = seats.flatMap((seat) => (seat.userId === entry.userId ? [seat.battleId] : []))
  if (own.length && (await playsOneBattle(tx, host))) return null
  return [...(await finishesOf(tx, own)).values()].includes(null) ? 'in-battle' : 'open'
}

/** Once its battle has started, such an event has no opponent left to plan for; a tournament without rounds goes on to rematches. */
async function playsOneBattle(tx: Context, host: EventHost) {
  const { event } = host
  if (host.kind === 'tournament') return event.rounds === 1
  if (host.game.leagueId !== undefined) return false
  const sealed = (await sealedEventEntriesFor(tx, event.id)).filter((row) => row.status === 'accepted' && row.rosterSnapshot !== undefined)
  const players = sealed.map((row) => ({ userId: row.userId, teamId: row.teamId ?? null }))
  return eventTableSides((event.format ?? null) as TableShape | null, players) !== null
}

async function playsOnInLeague(tx: Context, leagueId: string, userId: string, slot: number | undefined) {
  const league = await tx.db.groupLeagues.id.find(leagueId)
  if (league?.listsEach !== undefined) {
    const { table, complete } = await eliminationStanding(tx, league)
    const row = table.find((candidate) => candidate.userId === userId)
    return !complete && Boolean(row && !row.withdrawn && row.lists[(slot ?? 1) - 1] === null)
  }
  const players = await leaguePlayers(tx, leagueId)
  return players.some((row) => row.userId === userId && !row.withdrawn) && (await leagueUnfinished(tx, leagueId, players))
}

/** Whether a fixture between two players who are still in it is unfinished, unlike `leagueEnd`, which reads one nobody played as no league. */
async function leagueUnfinished(tx: Context, leagueId: string, players: Awaited<ReturnType<typeof leaguePlayers>>) {
  // A player whose account is gone has no row left to mark withdrawn.
  const playing = new Set(players.flatMap((row) => (row.withdrawn ? [] : [row.userId])))
  for (const pairing of await roundPairings(tx, leagueId))
    if (pairing.bId !== undefined && playing.has(pairing.aId) && playing.has(pairing.bId) && !(await pairingFinished(tx, pairing)))
      return true
  return false
}

/** The entrant read the allies' lists and may face them next, so a list stays sealed only among the allies who could read it. */
export async function unsealAllies(ctx: Context, entry: SealedEventEntryRow, cleared: Partial<SealedEventEntryRow>) {
  if (entry.teamId === undefined) return []
  // The team's Force Disposition and Warlord were chosen for the line-up it had.
  await clearTeamPicks(ctx, entry.eventId, new Set([entry.teamId]))
  const allies = (await sealedEventEntriesFor(ctx, entry.eventId)).filter(
    (row) => row.teamId === entry.teamId && row.userId !== entry.userId,
  )
  for (const ally of allies) await ctx.db.sealedEventEntries.key.update({ ...ally, ...cleared, ...UNSEALED })
  return allies.filter((ally) => ally.rosterSnapshot !== undefined).map((ally) => ally.userId)
}

export async function insertSealedEventEntry(ctx: Context, eventId: string, userId: string, status: 'accepted' | 'pending', now: number) {
  await ctx.db.sealedEventEntries.insert({
    key: JSON.stringify([eventId, userId]),
    eventId,
    userId,
    status,
    joinedAt: BigInt(now),
  })
}

export function sealedEventCommandInput<S extends z.ZodType>(inputSchema: S, value: unknown): z.output<S> {
  const parsed = inputSchema.safeParse(value)
  if (!parsed.success)
    throw new SenderError(
      `Invalid sealed event command: ${parsed.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`).join(', ')}`,
    )
  return parsed.data
}

export const sealedEventTimeInput = z.number().int().nonnegative()
export const sealedEventRosterLimitInput = z.number().int().positive().max(10_000)
export const sealedEventMemberLimitInput = z.number().int().min(SEALED_EVENT_MEMBER_MIN).max(SEALED_EVENT_MEMBER_MAX)
export const sealedEventFormatInput = z.enum(TABLE_SHAPES)
export const sealedEventRoundsInput = z.number().int().min(1).max(SWISS_ROUNDS_MAX).nullable()
/** A team tournament's team size and how a team match is won; null pairs players one by one. */
export const sealedEventTeamsInput = squadRuleSchema.nullable()
export const sealedEventPointsBudgetInput = z.number().int().min(POINTS_BUDGET_MIN).max(POINTS_BUDGET_MAX).nullable()
export const sealedEventScheduleInput = z.object({ playsAt: sealedEventTimeInput.nullable(), sealBy: sealedEventTimeInput.nullable() })

/** No budget when it matches the battle size or the format takes no override; null when it is refused. */
export function sealedEventPointsBudget(format: string | null, rosterLimit: number | null, budget: number | null) {
  if (budget === null || rosterLimit === null || budget === rosterLimit) return { budget: undefined }
  if (format !== '1v1' || pointsBudgetError(rosterLimit, budget)) return null
  return { budget }
}
export const sealedEventArmyPointsInput = z.number().int().min(1).max(POINTS_BUDGET_MAX).nullable()
export const sealedEventRuleInput = z.object({
  format: sealedEventFormatInput,
  rosterLimit: sealedEventRosterLimitInput,
  allowances: sealedEventAllowancesSchema.optional(),
  // Absent from an older client, which leaves the event's pairing and points as they stand.
  rounds: sealedEventRoundsInput.optional(),
  teams: sealedEventTeamsInput.optional(),
  pointsBudget: sealedEventPointsBudgetInput.optional(),
  soloPoints: sealedEventArmyPointsInput.optional(),
  allyPoints: sealedEventArmyPointsInput.optional(),
  sharedPoints: z.boolean().optional(),
})

export const eventPoints = (event: SealedEventRow) => ({
  format: (event.format ?? null) as TableShape | null,
  rosterLimit: event.rosterLimit ?? null,
  soloPoints: event.soloPoints ?? null,
  allyPoints: event.allyPoints ?? null,
  sharedPoints: event.sharedPoints ?? false,
})

type SealedBuilt = NonNullable<Roster['built']>

/** A pair that shares points is read beside the partner's sealed list. */
export function teamSeatRefusal(event: SealedEventRow, entry: SealedEventEntryRow, built: SealedBuilt, partner: SealedBuilt | null) {
  const seat = { requiredLimit: entry.requiredLimit ?? null, teamId: entry.teamId ?? null }
  const points = sealedEventEntryPoints(eventPoints(event), seat)
  if (points === null) return { refusal: 'wrong-limit' as const, points: null }
  const pair = sealedEventSharesPoints(eventPoints(event), seat) ? { partner } : undefined
  const refusal = sealedEventSeatRefusal(built, event.rosterLimit!, points, pair)
  // What the list may spend: its seat's points, or what its pair has left beside the partner's list.
  return { refusal, points: pair ? points * 2 - (partner ? pointsSpent(partner) : 0) : points }
}

function partnerBuilt(entries: readonly SealedEventEntryRow[], entry: SealedEventEntryRow) {
  if (entry.teamId === undefined) return null
  const partner = entries.find(
    (row) => row.userId !== entry.userId && row.teamId === entry.teamId && row.status === 'accepted' && row.rosterSnapshot !== undefined,
  )
  return rosterSnapshotOrNull(partner?.rosterSnapshot)?.built ?? null
}

export function sealedListsFit(event: SealedEventRow, entries: readonly SealedEventEntryRow[]) {
  const allowances = sealedEventAllowances(event)
  return entries.every((entry) => {
    if (entry.status !== 'accepted' || entry.rosterSnapshot === undefined) return true
    const sealed = rosterSnapshotOrNull(entry.rosterSnapshot)
    if (!sealed?.built || sealedEventAllowanceRefusal(sealed, allowances)) return false
    if (!sealedEventWarlordWaived(sealed, allowances) && !sealedEventWarlordValid(sealed)) return false
    const seat = { requiredLimit: entry.requiredLimit ?? null, teamId: entry.teamId ?? null }
    if (sealedEventEntryPoints(eventPoints(event), seat) === null) return true
    return teamSeatRefusal(event, entry, sealed.built, partnerBuilt(entries, entry)).refusal === null
  })
}

/** Null for an event created before allowances were recorded. */
export const sealedEventAllowances = (event: SealedEventRow) =>
  event.allowances === undefined ? null : parseSealedEventAllowances(event.allowances)
export const sealedEventDetailsInput = z.object({
  name: z.string().max(100),
  description: z.string().max(2_000),
  visibility: z.enum(SEALED_EVENT_VISIBILITIES),
  admission: z.enum(SEALED_EVENT_ADMISSIONS),
  playerLimit: sealedEventMemberLimitInput.nullable(),
})

/** Checks the rosters themselves beyond the checklist. */
/** With `only`, says whether these players' lists could be revealed and writes nothing. */
export async function revealSealedEvent(
  tx: Context,
  event: SealedEventRow,
  now: number,
  actorId: string,
  only?: { players: readonly string[] },
) {
  const all = (await sealedEventEntriesFor(tx, event.id)).filter((entry) => !only || only.players.includes(entry.userId))
  if (only && all.filter((entry) => entry.rosterSnapshot !== undefined).length < only.players.length)
    return { outcome: 'not-ready' as const }
  const sealBy = event.sealBy === undefined ? null : safeNumber(event.sealBy)
  // Past the roster deadline only those who sealed in time play, so the rest neither hold up the reveal nor join it.
  const entries = all.filter(
    (entry) => entry.status === 'accepted' && (!sealedEventSealingClosed({ sealBy }, now) || entry.rosterSnapshot !== undefined),
  )
  const checks = sealedEventRevealChecklist(
    {
      format: (event.format ?? null) as TableShape | null,
      rosterLimit: event.rosterLimit ?? null,
      sealBy,
      teams: event.teamSize === undefined ? null : { size: event.teamSize },
    },
    await sealedEventRevealEntries(tx, event.id, all),
    now,
  )
  if (!checks.every((check) => check.done)) return { outcome: 'not-ready' as const }
  let snapshots: Roster[] = []
  if (event.format !== undefined) {
    try {
      snapshots = entries.map((entry) => parseRosterSnapshot(entry.rosterSnapshot!))
    } catch {
      return { outcome: 'not-ready' as const }
    }
  }
  const allowances = sealedEventAllowances(event)
  if (
    event.format !== undefined &&
    snapshots.some((snapshot) => !sealedEventWarlordWaived(snapshot, allowances) && !sealedEventWarlordValid(snapshot, true))
  )
    return { outcome: 'invalid-warlords' as const, format: event.format }
  if (
    event.format !== undefined &&
    entries.some((entry, index) => {
      const format = event.format as TableShape
      const required = requiredSealedEventRosterLimit(format, event.rosterLimit ?? null, entry.requiredLimit ?? null, entry.teamId ?? null)
      const built = snapshots[index]!.built
      if (required === null || !built) return true
      if (format === '1v1') return built.limit !== required
      return teamSeatRefusal(event, entry, built, partnerBuilt(entries, entry)).refusal !== null
    })
  )
    return { outcome: 'not-ready' as const }
  const entrantIds = entries.map((entry) => entry.userId)
  if (only) return { outcome: 'revealed' as const, entrantIds }
  for (const entry of all.filter((row) => row.status === 'pending'))
    await tx.db.sealedEventEntries.key.update({ ...entry, status: 'rejected' })
  // The deadline left these out of play, and an entry still accepted could seal now, against every list the reveal shows.
  for (const entry of all.filter((row) => row.status === 'accepted' && row.rosterSnapshot === undefined))
    await tx.db.sealedEventEntries.key.update({ ...(await leaveSquad(tx, entry)), status: 'rejected' })
  // Recorded outright, so the card a pair agreed on by default survives one of its lists being unsealed.
  for (const team of await eventTeams(tx, event.id, all)) {
    if (team.disposition) await setTeamPick(tx, event.id, team.id, team.disposition)
    if (team.warlord) await setTeamWarlord(tx, event.id, team.id, team.warlord)
  }
  await tx.db.sealedEvents.id.update({ ...event, revealedAt: BigInt(now), revealedBy: actorId })
  return { outcome: 'revealed' as const, entrantIds }
}

async function sealedEventRevealEntries(ctx: Context, eventId: string, entries: SealedEventEntryRow[]) {
  const teams = await eventTeams(ctx, eventId, entries)
  const owing = new Set(teams.flatMap((team) => (team.owed ? team.userIds : [])))
  const leaderless = new Set(teams.flatMap((team) => (team.warlordOwed ? team.userIds : [])))
  return entries.map((entry) => ({
    userId: entry.userId,
    status: entry.status as SealedEventEntryStatus,
    submitted: entry.rosterSnapshot !== undefined,
    requiredLimit: entry.requiredLimit ?? null,
    teamId: entry.teamId ?? null,
    squadId: entry.squadId ?? null,
    dispositionOwed: owing.has(entry.userId),
    warlordOwed: leaderless.has(entry.userId),
  }))
}

export async function eventTeams(ctx: Context, eventId: string, entries: SealedEventEntryRow[]) {
  const picks = new Map((await ctx.db.sealedEventTeams.eventId.filter(eventId)).map((row) => [row.teamId, row.disposition]))
  const warlords = new Map((await ctx.db.sealedEventTeamWarlords.eventId.filter(eventId)).map((row) => [row.teamId, row.userId]))
  return sealedEventTeams(
    entries.map((entry) => ({
      userId: entry.userId,
      status: entry.status as SealedEventEntryStatus,
      teamId: entry.teamId ?? null,
      roster: entry.teamId ? rosterSnapshotOrNull(entry.rosterSnapshot) : null,
    })),
    picks,
    warlords,
  )
}

export async function setTeamPick(ctx: Context, eventId: string, teamId: string, disposition: string) {
  const key = JSON.stringify([eventId, teamId])
  const row = { key, eventId, teamId, disposition }
  await ctx.db.sealedEventTeams.key.upsert(row)
}

export async function setTeamWarlord(ctx: Context, eventId: string, teamId: string, userId: string) {
  const key = JSON.stringify([eventId, teamId])
  const row = { key, eventId, teamId, userId }
  await ctx.db.sealedEventTeamWarlords.key.upsert(row)
}

export async function clearTeamPicks(ctx: Context, eventId: string, teamIds?: ReadonlySet<string>) {
  for (const row of await ctx.db.sealedEventTeams.eventId.filter(eventId))
    if (!teamIds || teamIds.has(row.teamId)) await ctx.db.sealedEventTeams.key.delete(row.key)
  for (const row of await ctx.db.sealedEventTeamWarlords.eventId.filter(eventId))
    if (!teamIds || teamIds.has(row.teamId)) await ctx.db.sealedEventTeamWarlords.key.delete(row.key)
}

export const sealedEventCommand = procedure({ payload: t.string() }, (tx, { payload }) => sealedEventCommandIn(tx, [payload]))

const groupDetailsInput = z.object({
  name: z.string().min(1).max(GROUP_NAME_MAX_LENGTH),
  description: z.string().max(GROUP_DESCRIPTION_MAX_LENGTH),
  visibility: z.enum(SEALED_EVENT_VISIBILITIES),
  admission: z.enum(SEALED_EVENT_ADMISSIONS),
})

export const leagueSeed = z.number().int().min(0).max(GROUP_LEAGUE_SEED_MAX)

const groupCommandInput = z.discriminatedUnion('op', [
  groupDetailsInput.extend({ op: z.literal('create'), id: idInput, token: idInput, ownerId: idInput, now: sealedEventTimeInput }),
  groupDetailsInput.extend({ op: z.literal('update'), token: idInput, actorId: idInput }),
  z.object({ op: z.literal('delete'), token: idInput, actorId: idInput }),
  z.object({ op: z.literal('join'), token: idInput, userId: idInput, now: sealedEventTimeInput }),
  z.object({ op: z.literal('leave'), token: idInput, userId: idInput }),
  z.object({ op: z.literal('moderate'), token: idInput, actorId: idInput, userId: idInput, accept: z.boolean() }),
  z.object({ op: z.literal('remove'), token: idInput, actorId: idInput, userId: idInput }),
  z.object({ op: z.literal('set-admins'), token: idInput, actorId: idInput, userIds: z.array(idInput).max(GROUP_ADMIN_MAX) }),
  z.object({ op: z.literal('league-join'), token: idInput, userId: idInput, now: sealedEventTimeInput }),
  z.object({ op: z.literal('league-leave'), token: idInput, userId: idInput }),
  z.object({
    op: z.literal('league-draw'),
    token: idInput,
    actorId: idInput,
    leagueId: idInput,
    seed: leagueSeed,
    now: sealedEventTimeInput,
  }),
  z.object({
    op: z.literal('league-publish'),
    token: idInput,
    actorId: idInput,
    seed: leagueSeed,
    playerIds: z.array(idInput).max(GROUP_LEAGUE_PLAYERS_MAX),
    now: sealedEventTimeInput,
  }),
  z.object({
    op: z.literal('league-deadline'),
    token: idInput,
    actorId: idInput,
    round: z.number().int().min(1).max(GROUP_LEAGUE_PLAYERS_MAX),
    deadline: sealedEventTimeInput.nullable(),
  }),
  z.object({
    op: z.literal('league-rounds'),
    token: idInput,
    actorId: idInput,
    order: z.array(z.number().int().min(1).max(GROUP_LEAGUE_PLAYERS_MAX)).min(1).max(GROUP_LEAGUE_PLAYERS_MAX),
    seen: z
      .array(z.string().max(MAX_ID_LENGTH * 2))
      .min(1)
      .max(GROUP_LEAGUE_PLAYERS_MAX),
  }),
  z.object({ op: z.literal('league-delete'), token: idInput, actorId: idInput }),
  z.object({
    op: z.literal('league-next'),
    token: idInput,
    actorId: idInput,
    leagueId: idInput,
    seed: leagueSeed,
    /** Where the next league seals its lists, used only when this one sealed them; absent from a server released before. */
    eventId: idInput.optional(),
    eventToken: idInput.optional(),
    /** Where a list elimination league's lists after the first are sealed. */
    moreEvents: z
      .array(z.object({ id: idInput, token: idInput }))
      .max(LEAGUE_LISTS_MAX - 1)
      .default([]),
    now: sealedEventTimeInput,
  }),
  z.object({
    op: z.literal('league-round'),
    token: idInput,
    actorId: idInput,
    round: z.number().int().min(2),
  }),
  z.object({
    op: z.literal('league-pick'),
    token: idInput,
    /** The player themselves, or an organizer standing in for one. */
    actorId: idInput,
    userId: idInput,
    fixture: z.string().max(MAX_ID_LENGTH * 2),
    list: z.number().int().min(1).max(LEAGUE_LISTS_MAX),
  }),
  z.object({ op: z.literal('league-clock'), token: idInput, actorId: idInput, minutes: clockLimitMinutes.nullable() }),
])

export async function groupMemberRows(ctx: Context, group: GroupRow) {
  return (await ctx.db.groupMembers.groupId.filter(group.id)).sort(byJoined).map(memberOf)
}

function memberOf(row: RowOf<typeof schema.groupMembers>) {
  return { userId: row.userId, status: row.status as GroupMemberStatus, role: row.role as GroupRole, joinedAt: row.joinedAt }
}

async function insertGroupMember(ctx: Context, groupId: string, userId: string, status: GroupMemberStatus, now: number) {
  await ctx.db.groupMembers.insert({
    key: groupMemberKey(groupId, userId),
    groupId,
    userId,
    status,
    role: 'member',
    joinedAt: BigInt(now),
  })
}

type GroupInput<Op> = Extract<z.infer<typeof groupCommandInput>, { op: Op }>
type GroupMembers = Awaited<ReturnType<typeof groupMemberRows>>

/** A private group's games are listed to its members alone, which the group's own signal does not refresh. */
const touchMembership = (ctx: Context, userId: string) => touchProduct(ctx, userId, 'groups', 'sealed-events')

export const groupCommand = procedure({ payload: t.string() }, async (tx, { payload }) => {
  const input = decodePayload(groupCommandInput, textArg.parse(payload), 'Invalid group command')
  if (input.op === 'create') {
    await tx.db.groups.insert({
      id: input.id,
      token: input.token,
      ownerId: input.ownerId,
      name: input.name,
      description: input.description,
      visibility: input.visibility,
      admission: input.admission,
      createdAt: BigInt(input.now),
    })
    await insertGroupMember(tx, input.id, input.ownerId, 'accepted', input.now)
    await touchGroup(tx, input.id)
    return 'created'
  }
  const group = await tx.db.groups.token.find(input.token)
  if (!group) return 'missing'
  const members = await groupMemberRows(tx, group)

  if (input.op === 'join') {
    const existing = await tx.db.groupMembers.key.find(groupMemberKey(group.id, input.userId))
    if (existing) return { status: existing.status, organizerIds: [] }
    if (members.length >= GROUP_MEMBER_MAX) return 'full'
    const status = group.admission === 'automatic' ? 'accepted' : 'pending'
    await insertGroupMember(tx, group.id, input.userId, status, input.now)
    await touchGroup(tx, group.id)
    if (status === 'accepted') await touchMembership(tx, input.userId)
    const organizerIds =
      status === 'pending' ? members.filter((member) => isGroupOrganizer(group, members, member.userId)).map((member) => member.userId) : []
    return { status, organizerIds }
  }
  if (input.op === 'leave') {
    if (input.userId === group.ownerId) return 'owner'
    if (!(await tx.db.groupMembers.key.find(groupMemberKey(group.id, input.userId)))) return 'missing'
    await touchGroup(tx, group.id)
    await touchMembership(tx, input.userId)
    await tx.db.groupMembers.key.delete(groupMemberKey(group.id, input.userId))
    await leaveLeague(tx, group.id, input.userId)
    await leaveHiddenListGames(tx, group, input.userId)
    await resolveGroupRequests(tx, group, [input.userId])
    return 'left'
  }
  const league = await tx.db.groupLeagues.groupId.find(group.id)
  if (input.op === 'league-join') {
    if (!league) return 'missing'
    // Players joining after publication sit this league out.
    if (league.publishedAt !== undefined) return 'published'
    if (!(await isGroupMember(tx, group.id, input.userId))) return 'forbidden'
    // A league that seals lists takes its players in as they seal.
    if ((await leagueGameHosts(tx, group, league.id)).length) return 'seal'
    const key = leaguePlayerKey(league.id, input.userId)
    if (await tx.db.groupLeaguePlayers.key.find(key)) return 'joined'
    if ((await leaguePlayers(tx, league.id)).length >= GROUP_LEAGUE_PLAYERS_MAX) return 'full'
    await tx.db.groupLeaguePlayers.insert({ key, leagueId: league.id, userId: input.userId, joinedAt: BigInt(input.now), withdrawn: false })
    await touchGroup(tx, group.id)
    return 'joined'
  }
  if (input.op === 'league-leave') {
    if (!(await leaveLeague(tx, group.id, input.userId))) return 'missing'
    await touchGroup(tx, group.id)
    return 'left'
  }
  if (input.op === 'league-pick') {
    if (input.actorId !== input.userId && !isGroupOrganizer(group, members, input.actorId)) return 'forbidden'
    const result = await pickLeagueList(tx, league, input)
    if (typeof result === 'object') await touchGroup(tx, group.id)
    return result
  }

  const owner = input.actorId === group.ownerId
  if (!(input.op === 'delete' || input.op === 'set-admins' ? owner : isGroupOrganizer(group, members, input.actorId))) return 'forbidden'

  if (input.op === 'update') return updateGroup(tx, group, members, input)
  if (input.op === 'delete') {
    await deleteGroup(tx, group)
    return 'deleted'
  }
  if (input.op === 'moderate') {
    const row = await tx.db.groupMembers.key.find(groupMemberKey(group.id, input.userId))
    if (!row || row.status !== 'pending') return 'missing'
    if (input.accept) await tx.db.groupMembers.key.update({ ...row, status: 'accepted' })
    else await tx.db.groupMembers.key.delete(row.key)
    await touchGroup(tx, group.id)
    await touchMembership(tx, input.userId)
    await resolveGroupRequests(tx, group, [input.userId])
    return input.accept ? 'accepted' : 'rejected'
  }
  if (input.op === 'remove') {
    const row = await tx.db.groupMembers.key.find(groupMemberKey(group.id, input.userId))
    if (!row) return 'missing'
    // Only the owner removes an admin, so admins cannot remove each other.
    if (input.userId === group.ownerId || (row.role === 'admin' && !owner)) return 'forbidden'
    await touchGroup(tx, group.id)
    await touchMembership(tx, input.userId)
    await tx.db.groupMembers.key.delete(row.key)
    await leaveLeague(tx, group.id, input.userId)
    await leaveHiddenListGames(tx, group, input.userId)
    return 'removed'
  }
  if (input.op === 'league-draw') {
    // A published draw is fixed, so no fixture already played is ever drawn again.
    if (league?.publishedAt !== undefined) return 'published'
    if (league) await tx.db.groupLeagues.id.update({ ...league, seed: input.seed })
    else
      await tx.db.groupLeagues.insert({
        id: input.leagueId,
        groupId: group.id,
        seed: input.seed,
        createdAt: BigInt(input.now),
      })
    await touchGroup(tx, group.id)
    return 'drawn'
  }
  if (input.op === 'league-publish') return publishLeague(tx, group, league, input)
  if (input.op === 'league-deadline') {
    if (league?.publishedAt === undefined) return 'missing'
    const rounds = Math.max(0, ...(await roundPairings(tx, league.id)).map((pairing) => pairing.round))
    if (input.round > rounds) return 'missing'
    const saved = leagueDeadlines(league)
    const deadlines = Array.from({ length: rounds }, (_, index) => saved[index] ?? null)
    deadlines[input.round - 1] = input.deadline
    await tx.db.groupLeagues.id.update({ ...league, deadlines: JSON.stringify(deadlines) })
    await touchGroup(tx, group.id)
    return 'set'
  }
  if (input.op === 'league-round') {
    const result = await startEliminationRound(tx, league, input.round)
    if (typeof result === 'object') await touchGroup(tx, group.id)
    return result
  }
  if (input.op === 'league-rounds') return reorderLeagueRounds(tx, group, league, input)
  if (input.op === 'league-clock') {
    if (!league) return 'missing'
    await tx.db.groupLeagues.id.update({ ...league, clockLimitMinutes: input.minutes ?? undefined })
    await fixClocks(tx, league.id, input.minutes, input.actorId)
    await touchGroup(tx, group.id)
    return 'set'
  }
  if (input.op === 'league-delete') {
    if (!league) return 'missing'
    await endLeague(tx, league)
    await touchGroup(tx, group.id)
    return 'deleted'
  }
  if (input.op === 'league-next') return startNextLeague(tx, group, league, input)
  return setGroupAdmins(tx, group, members, input)
})

async function updateGroup(tx: Context, group: GroupRow, members: GroupMembers, input: GroupInput<'update'>) {
  await tx.db.groups.id.update({
    ...group,
    name: input.name,
    description: input.description,
    visibility: input.visibility,
    admission: input.admission,
  })
  // Opening the door lets in everyone already waiting at it.
  const admitted = input.admission === 'automatic' ? members.filter((member) => member.status === 'pending') : []
  for (const member of admitted) {
    const row = await tx.db.groupMembers.key.find(groupMemberKey(group.id, member.userId))
    if (row) await tx.db.groupMembers.key.update({ ...row, status: 'accepted' })
  }
  await touchGroup(tx, group.id)
  const admittedIds = admitted.map((member) => member.userId)
  for (const userId of admittedIds) await touchMembership(tx, userId)
  // Who may find the group's games changed for everybody, not only for its members.
  if (input.visibility !== group.visibility) await touchPublic(tx, 'sealed-events')
  await resolveGroupRequests(tx, group, admittedIds)
  return { admitted: admittedIds }
}

async function publishLeague(tx: Context, group: GroupRow, league: LeagueRow | null, input: GroupInput<'league-publish'>) {
  if (!league) return 'missing'
  if (league.publishedAt !== undefined) return 'published'
  const players = (await leaguePlayers(tx, league.id)).map((row) => row.userId)
  // What is published is the draw the organizer reviewed, not one a later join or redraw changed.
  if (input.seed !== league.seed || JSON.stringify(players.toSorted()) !== JSON.stringify(input.playerIds.toSorted())) return 'stale'
  if (players.length < GROUP_LEAGUE_PLAYERS_MIN) return 'too-few'
  // Publishing reveals a league's sealed lists, so every player must have one sealed and the reveal must hold.
  const games = await leagueGameHosts(tx, group, league.id)
  // Every list is checked before any is revealed, since a refusal keeps whatever was written before it.
  for (const game of games)
    if ((await revealSealedEvent(tx, game.event, input.now, input.actorId, { players })).outcome !== 'revealed') return 'unsealed'
  for (const game of games) {
    const sealedIds = await sealedEventPlayerIds(tx, game.event.id)
    if (players.some((userId) => !sealedIds.includes(userId))) return 'unsealed'
    // Only the league's players are revealed: an entry left by a member who never got in, such as a refused seal, is dropped.
    for (const entry of await sealedEventEntriesFor(tx, game.event.id))
      if (!players.includes(entry.userId)) await tx.db.sealedEventEntries.key.delete(entry.key)
    if ((await revealSealedEvent(tx, game.event, input.now, input.actorId)).outcome !== 'revealed') return 'unsealed'
    await touchEvent(tx, game)
  }
  if (league.listsEach !== undefined) await pairEliminationRound(tx, league)
  else
    for (const [index, tables] of leagueDraw(players, league.seed).entries())
      for (const [at, [aId, bId]] of tables.entries())
        await tx.db.roundPairings.insert({
          key: JSON.stringify([league.id, index + 1, at + 1]),
          eventId: league.id,
          round: index + 1,
          table: at + 1,
          aId,
          bId: bId ?? undefined,
        })
  await tx.db.groupLeagues.id.update({ ...league, publishedAt: BigInt(input.now), completionNotice: 'pending' })
  await touchGroup(tx, group.id)
  return 'published'
}

async function reorderLeagueRounds(tx: Context, group: GroupRow, league: LeagueRow | null, input: GroupInput<'league-rounds'>) {
  // A list elimination league pairs each round on the one before it, so its rounds have no other order.
  if (league?.publishedAt === undefined || league.listsEach !== undefined) return 'missing'
  const pairings = await roundPairings(tx, league.id)
  const rounds = Math.max(0, ...pairings.map((pairing) => pairing.round))
  const started = new Set(pairings.flatMap((pairing) => (pairing.battleId === undefined ? [] : [pairing.round])))
  // `order` names rounds by the numbers the page read, so a page another reorder has since changed is refused rather
  // than applied to rounds it never saw.
  const roundOf = new Map(pairings.map((pairing) => [pairing.key, pairing.round]))
  if (input.seen.length !== rounds || input.seen.some((key, at) => roundOf.get(key) !== at + 1)) return 'stale'
  // Checked against the fixtures as stored now, so a page that read them before a game started can't move its round.
  if (!leagueRoundOrderHolds(rounds, started, input.order)) return 'locked'
  const place = new Map(input.order.map((round, at) => [round, at + 1]))
  // A fixture keeps the key publishing gave it, so a page that read it before the move still names the same two players.
  for (const pairing of pairings) {
    const round = place.get(pairing.round)!
    if (round !== pairing.round) await tx.db.roundPairings.key.update({ ...pairing, round })
  }
  // A slot whose games changed hasn't reminded its new players, so its deadline reminds again when due.
  const reminded = leagueRounds(league.remindedDeadlines)
  const remindedDeadlines = Array.from({ length: rounds }, (_, at) => (input.order[at] === at + 1 ? (reminded[at] ?? null) : null))
  await tx.db.groupLeagues.id.update({ ...league, remindedDeadlines: JSON.stringify(remindedDeadlines) })
  await touchGroup(tx, group.id)
  return 'reordered'
}

async function startNextLeague(tx: Context, group: GroupRow, league: LeagueRow | null, input: GroupInput<'league-next'>) {
  if (league?.publishedAt === undefined) return 'missing'
  const rows = await leaguePlayers(tx, league.id)
  // Only a complete league moves on, so a stale page cannot end one whose last game has been reopened.
  if (league.listsEach === undefined ? await leagueUnfinished(tx, league.id, rows) : !(await eliminationStanding(tx, league)).complete)
    return 'unfinished'
  // The next league opens as a draft, so nothing is played until an organizer reviews and publishes its draw.
  const players = []
  for (const row of rows) if (!row.withdrawn && (await isGroupMember(tx, group.id, row.userId))) players.push(row)
  const sealed = await leagueGameHosts(tx, group, league.id)
  const events = [
    ...(input.eventId === undefined || input.eventToken === undefined ? [] : [{ id: input.eventId, token: input.eventToken }]),
    ...input.moreEvents,
  ]
  if (sealed.length > events.length) return 'missing'
  await endLeague(tx, league)
  await tx.db.groupLeagues.insert({
    id: input.leagueId,
    groupId: group.id,
    seed: input.seed,
    createdAt: BigInt(input.now),
    clockLimitMinutes: league.clockLimitMinutes,
    listsEach: league.listsEach,
    listVariety: league.listVariety,
  })
  // A league that sealed lists seals again on the same terms, and its players join by sealing new ones.
  for (const [index, { game, event }] of sealed.entries()) {
    const createdAt = BigInt(input.now)
    const { id, token } = events[index]!
    await tx.db.sealedEvents.insert({
      ...event,
      id,
      token,
      createdAt,
      revealedAt: undefined,
      revealedBy: undefined,
      remindedAt: undefined,
      roundEndsAt: undefined,
    })
    await tx.db.hiddenListGames.insert({
      ...game,
      eventId: id,
      creatorId: input.actorId,
      createdAt,
      supersededAt: undefined,
      leagueId: input.leagueId,
    })
  }
  if (!sealed.length)
    for (const row of players)
      await tx.db.groupLeaguePlayers.insert({ ...row, key: leaguePlayerKey(input.leagueId, row.userId), leagueId: input.leagueId })
  await touchGroup(tx, group.id)
  return 'drawn'
}

async function setGroupAdmins(tx: Context, group: GroupRow, members: GroupMembers, input: GroupInput<'set-admins'>) {
  const userIds = new Set(input.userIds)
  if (
    [...userIds].some(
      (userId) => userId === group.ownerId || !members.some((member) => member.userId === userId && member.status === 'accepted'),
    )
  )
    return 'not-members'
  const added: string[] = []
  for (const member of members) {
    if (member.userId === group.ownerId) continue
    const role = userIds.has(member.userId) ? 'admin' : 'member'
    if (role === member.role) continue
    if (role === 'admin') added.push(member.userId)
    const row = await tx.db.groupMembers.key.find(groupMemberKey(group.id, member.userId))
    if (row) await tx.db.groupMembers.key.update({ ...row, role })
  }
  await touchGroup(tx, group.id)
  return { added }
}

const activeLeaguePlayers = async (ctx: Context, leagueId: string) =>
  new Set((await leaguePlayers(ctx, leagueId)).flatMap((row) => (row.withdrawn ? [] : [row.userId])))

async function fixtureStatus(ctx: Context, fixture: RowOf<typeof schema.roundPairings>, playing: ReadonlySet<string>) {
  const battle =
    fixture.battleId === undefined ? null : ({ status: (await pairingFinished(ctx, fixture)) ? 'finished' : 'playing' } as const)
  return leagueFixtureStatus({ aId: fixture.aId, bId: fixture.bId ?? null, battle }, (userId) => playing.has(userId))
}

/**
 * Records each reminder in the transaction that picks its recipients, so it goes out once however many servers ask, even with
 * nobody left to remind.
 */
export const claimLeagueDeadlineReminders = procedure({}, async (tx, _input) => {
  const now = safeNumber(tx.now)
  const reminders: { groupToken: string; round: number; recipientIds: string[] }[] = []
  for (const league of await tx.db.groupLeagues.iter()) {
    if (league.publishedAt === undefined || league.deadlines === undefined) continue
    const deadlines = leagueDeadlines(league)
    const reminded = leagueRounds(league.remindedDeadlines)
    const due = deadlines.map((deadline, index) => leagueDeadlineReminderDue(deadline, reminded[index] ?? null, now))
    if (!due.includes(true)) continue
    const group = await tx.db.groups.id.find(league.groupId)
    if (!group) continue
    const playing = await activeLeaguePlayers(tx, league.id)
    const recipients = new Map<number, string[]>()
    for (const fixture of await roundPairings(tx, league.id)) {
      if (!due[fixture.round - 1]) continue
      if (leagueFixtureUnfinished(await fixtureStatus(tx, fixture, playing)))
        recipients.set(fixture.round, [...(recipients.get(fixture.round) ?? []), fixture.aId, fixture.bId!])
    }
    for (const [round, recipientIds] of recipients) reminders.push({ groupToken: group.token, round, recipientIds })
    await tx.db.groupLeagues.id.update({
      ...league,
      remindedDeadlines: JSON.stringify(deadlines.map((deadline, index) => (due[index] ? deadline : (reminded[index] ?? null)))),
    })
  }
  return reminders
})

/** Records each announcement in the transaction that picks its recipients, so it goes out once however many servers ask. */
export const claimCompleteLeagues = procedure({}, async (tx, _input) => {
  const announcements: { groupToken: string; recipientIds: string[] }[] = []
  for (const league of await tx.db.groupLeagues.iter()) {
    if (league.publishedAt === undefined || league.completionNotice === 'sent') continue
    const playing = await activeLeaguePlayers(tx, league.id)
    const fixtures = []
    for (const fixture of await roundPairings(tx, league.id)) fixtures.push({ status: await fixtureStatus(tx, fixture, playing) })
    if (league.listsEach === undefined ? !leagueComplete(fixtures) : !(await eliminationStanding(tx, league)).complete) {
      if (league.completionNotice === undefined) await tx.db.groupLeagues.id.update({ ...league, completionNotice: 'pending' })
      continue
    }
    const group = await tx.db.groups.id.find(league.groupId)
    if (group && league.completionNotice === 'pending') announcements.push({ groupToken: group.token, recipientIds: [...playing] })
    await tx.db.groupLeagues.id.update({ ...league, completionNotice: 'sent' })
  }
  return announcements
})

/**
 * A finished round of a list elimination league waits on its organizers, who may not have played in it, so they are told once,
 * and never of one they have already followed.
 */
export const claimFinishedLeagueRounds = procedure({}, async (tx, _input) => {
  const finished: { groupToken: string; round: number; recipientIds: string[] }[] = []
  for (const league of await tx.db.groupLeagues.iter()) {
    if (league.publishedAt === undefined || league.listsEach === undefined) continue
    const { pairings, unfinished, complete } = await eliminationStanding(tx, league)
    const round = Math.max(0, ...pairings.map((pairing) => pairing.round))
    if (unfinished || complete || league.roundNotice === round) continue
    const group = await tx.db.groups.id.find(league.groupId)
    if (group) finished.push({ groupToken: group.token, round, recipientIds: await groupOrganizerIds(tx, group) })
    await tx.db.groupLeagues.id.update({ ...league, roundNotice: round })
  }
  return finished
})

export const groupByToken = readProcedure({ token: t.string() }, async (tx, { token }) => {
  if (token.length > MAX_ID_LENGTH) throw new SenderError('Invalid group token')
  const group = await tx.db.groups.token.find(token)
  if (!group) return null
  // Independent reads go out together, so the transaction's connection pipelines them instead of waiting on each.
  const [games, members, league, battlesRevision, pastLeagues] = await Promise.all([
    groupGames(tx, group),
    groupMemberRows(tx, group),
    leagueRecord(tx, group),
    groupBattlesRevision(tx, group.id),
    pastGroupLeagues(tx, group),
  ])
  return { group, members, games, league, battlesRevision, pastLeagues }
})

async function groupGames(tx: Context, group: GroupRow) {
  const hosts = await hiddenListGameHosts(tx, group)
  const eventIds = hosts.map((host) => host.event.id)
  const [started, entries] = await Promise.all([
    tx.db.eventBattles.eventId.filterAny(eventIds),
    tx.db.sealedEventEntries.eventId.filterAny(eventIds),
  ])
  entries.sort(byJoined)
  return Promise.all(
    hosts.map(async (host) => {
      const { event } = host
      const battleIds = started.flatMap((row) => (row.eventId === event.id ? [row.battleId] : []))
      const [pastAt, played, playing] = await Promise.all([
        gamePastAt(tx, host),
        playedPairs(tx, battleIds),
        unfinishedPlayers(tx, battleIds),
      ])
      return {
        token: event.token,
        createdAt: event.createdAt,
        pastAt,
        revealedAt: event.revealedAt ?? null,
        playsAt: event.playsAt ?? null,
        sealBy: event.sealBy ?? null,
        format: event.format ?? null,
        rosterLimit: event.rosterLimit ?? null,
        pointsBudget: event.pointsBudget ?? null,
        soloPoints: event.soloPoints ?? null,
        allyPoints: event.allyPoints ?? null,
        sharedPoints: event.sharedPoints ?? false,
        players: entries
          .filter((entry) => entry.eventId === event.id && entry.status === 'accepted')
          .map((entry) => ({
            userId: entry.userId,
            sealed: entry.rosterSnapshot !== undefined,
            teamId: entry.teamId ?? null,
            requiredLimit: entry.requiredLimit ?? null,
          })),
        played,
        battles: battleIds.length,
        playing,
      }
    }),
  )
}

async function pastGroupLeagues(tx: Context, group: GroupRow) {
  const past = (await tx.db.pastGroupLeagues.groupId.filter(group.id)).sort((one, other) => Number(other.endedAt - one.endedAt))
  return Promise.all(
    past.map(async (league) => {
      const [pairings, games] = await Promise.all([roundPairings(tx, league.id), leagueGameViews(tx, group, league.id)])
      return {
        id: league.id,
        publishedAt: league.publishedAt,
        endedAt: league.endedAt,
        players: JSON.parse(league.players) as { userId: string; withdrawn: boolean }[],
        game: games[0] ?? null,
        elimination: league.listsEach === undefined ? null : { listsEach: league.listsEach, games },
        fixtures: await pairingViews(tx, pairings),
      }
    }),
  )
}

/**
 * The side a player left or sits on while an ally there had a sealed list, which they could read, so they play on that side or
 * not at all.
 */
export async function heldSide(ctx: Context, event: SealedEventRow, userId: string, entry: SealedEventEntryRow | undefined) {
  const left = z.record(z.string(), z.string()).parse(JSON.parse(event.sideLocks ?? '{}'))[userId]
  if (left !== undefined || entry?.teamId === undefined) return left
  const beside = (await sealedEventEntriesFor(ctx, event.id)).some(
    (row) => row.teamId === entry.teamId && row.userId !== userId && row.rosterSnapshot !== undefined,
  )
  return beside ? entry.teamId : undefined
}
