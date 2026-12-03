import { z } from 'zod'
import { pointsBudgetOf, validate, withinArmyPoints } from '../../../core/battle'
import { clockLimitMinutes, commandSchema, rosterSnapshotOrNull } from '../../../core/commands'
import { HIDDEN_LIST_GAME_SIDES, hiddenListGameTimeZoneSchema, isGroupOrganizer } from '../../../core/group'
import { GROUP_LEAGUE_PLAYERS_MAX } from '../../../core/groupLeague'
import {
  alliedSealedEventRosterLimit,
  mayRemindSealedEvent,
  mayRevealSealedEvent,
  requiredSealedEventRosterLimit,
  SEALED_EVENT_ADMIN_MAX,
  SEALED_EVENT_MEMBER_MAX,
  sealedEventAllowanceRefusal,
  sealedEventAllowancesSchema,
  sealedEventArmyPointsError,
  type SealedEventEntryStatus,
  sealedEventPlacesSeat,
  sealedEventRegistrationFull,
  sealedEventReminderRecipients,
  sealedEventSharesPoints,
  sealedEventWarlordValid,
  sealedEventWarlordWaived,
} from '../../../core/sealedEvent'
import { revealedSquadPicks, SQUAD_NAME_MAX_LENGTH, squadPairing, squadPickRefusal, squadTables } from '../../../core/squad'
import { SWISS_ROUNDS_MAX } from '../../../core/swiss'
import type { SyncProductActionName } from '../../../core/syncProductActions'
import type { TableShape } from '../../../core/tableShape'
import { teamDispositionChoices } from '../../../core/teamDisposition'
import type * as schema from '../../../db/schema'
import { type Context, operatorTx, type RowOf, SenderError, spacetime, t } from '../runtime'
import { productSyncRefusal } from '../syncOutcome'
import {
  acceptFriendIn,
  acceptFriendInviteIn,
  activeLoan,
  addFavouriteDatasheetIn,
  addFavouriteDetachmentIn,
  addFavouriteFactionIn,
  addToCollectionIn,
  admitWaiting,
  appendOrganizerCommand,
  battleState,
  cancelFriendInviteIn,
  changeRosterFoldersIn,
  clearSquads,
  clearTeamPicks,
  createBattleIn,
  decodePayload,
  deleteAbilityReminderIn,
  deleteHost,
  eventPoints,
  eventTeams,
  finishedAt,
  fixClock,
  fixClocks,
  forgetMatchupIn,
  friendshipBetween,
  groupMemberRows,
  heldSide,
  hiddenListGameHosts,
  hiddenListGameSeat,
  holdToSide,
  hostEntryRules,
  hostOrganizerIds,
  idInput,
  indexGroupBattle,
  insertBattle,
  insertSealedEventEntry,
  isGroupMember,
  latestSwissRound,
  LEAGUE_GAME_OPERATIONS,
  leaguePlayerKey,
  leaguePlayers,
  leagueSeed,
  leaveSquad,
  MAX_ID_LENGTH,
  namedHost,
  noticeAboutEvent,
  nowMs,
  openFixture,
  pairingFinished,
  pastHiddenListGame,
  productJson,
  rejectFriendIn,
  rememberMatchupIn,
  removeBattleIn,
  removeFavouriteDatasheetIn,
  removeFavouriteDetachmentIn,
  removeFavouriteFactionIn,
  removeFriendIn,
  removeFromCollectionIn,
  replaceFriendInviteIn,
  requestFriendIn,
  resolveEntryRequests,
  resolveNotices,
  revealSealedEvent,
  roundPairings,
  safeNumber,
  saveAbilityReminderIn,
  SEAL_NOTICE_KINDS,
  sealedEventAllowances,
  sealedEventArmyPointsInput,
  sealedEventCommandInput,
  sealedEventDetailsInput,
  sealedEventEntriesFor,
  sealedEventFormatInput,
  sealedEventMemberLimitInput,
  sealedEventPointsBudget,
  sealedEventPointsBudgetInput,
  sealedEventRosterLimitInput,
  sealedEventRosterSharingState,
  sealedEventRoundsInput,
  sealedEventRuleInput,
  sealedEventScheduleInput,
  sealedEventTeamsInput,
  sealedEventTimeInput,
  sealedListsFit,
  setCollectionCountsAsIn,
  setCollectionModelsIn,
  setCollectionProgressIn,
  setCollectionWantedIn,
  setPlayerDefaultsIn,
  setPushEnabledIn,
  setTeamPick,
  setTeamWarlord,
  squadMembers,
  squadPickRows,
  squadRoundPaired,
  teamSeatRefusal,
  textArg,
  touchEvent,
  touchEventById,
  touchProduct,
  UNSEALED,
  unsealAllies,
  updateOnboardingIn,
  updateOwnedRoster,
} from '.'

export async function sealedEventCommandIn(tx: Context, args: unknown[]) {
  const [payload] = z.tuple([textArg]).parse(args)
  const value = decodePayload(z.unknown(), payload, 'Invalid sealed event command')
  const operation = sealedEventCommandInput(z.object({ op: z.string() }), value).op
  if (operation === 'create' || operation === 'create-hidden-list-game') {
    const input = sealedEventCommandInput(
      z.object({
        eventId: idInput,
        eventToken: idInput,
        ownerId: idInput,
        format: sealedEventFormatInput.nullable(),
        rosterLimit: sealedEventRosterLimitInput.nullable(),
        allowances: sealedEventAllowancesSchema.default([]),
        ownerPlays: z.boolean().default(false),
        rounds: sealedEventRoundsInput.default(null),
        teams: sealedEventTeamsInput.default(null),
        pointsBudget: sealedEventPointsBudgetInput.default(null),
        soloPoints: sealedEventArmyPointsInput.default(null),
        allyPoints: sealedEventArmyPointsInput.default(null),
        sharedPoints: z.boolean().default(false),
        schedule: sealedEventScheduleInput.default({ playsAt: null, sealBy: null }),
        clockLimitMinutes: clockLimitMinutes.nullable().default(null),
        now: sealedEventTimeInput,
      }),
      value,
    )
    const points = sealedEventPointsBudget(input.format ?? '1v1', input.rosterLimit, input.pointsBudget)
    if (
      !points ||
      (input.rounds !== null && (input.format ?? '1v1') !== '1v1') ||
      // Teams meet in Swiss rounds, so only a Swiss tournament has them.
      (input.teams !== null && (input.rounds === null || operation !== 'create')) ||
      sealedEventArmyPointsError(input.format ?? '1v1', input)
    )
      return productJson('forbidden')
    const createdAt = BigInt(input.now)
    if (operation === 'create') {
      const tournament = sealedEventCommandInput(sealedEventDetailsInput.extend({ id: idInput, token: idInput }), value)
      if (!tournament.name.trim()) return productJson('forbidden')
      if (!sealedEventPlacesSeat(input.format, tournament.playerLimit)) return productJson('too-small')
      await tx.db.tournaments.insert({
        id: tournament.id,
        token: tournament.token,
        eventId: input.eventId,
        ownerId: input.ownerId,
        name: tournament.name,
        description: tournament.description,
        visibility: tournament.visibility,
        admission: tournament.admission,
        playerLimit: tournament.playerLimit ?? undefined,
        createdAt,
      })
    } else {
      const group = await tx.db.groups.token.find(sealedEventCommandInput(z.object({ groupToken: idInput }), value).groupToken)
      // A group's game is casual, so Swiss rounds are a tournament's alone.
      if (!group || input.rounds !== null || !isGroupOrganizer(group, await groupMemberRows(tx, group), input.ownerId))
        return productJson('forbidden')
      const { timeZone, league } = sealedEventCommandInput(
        z.object({
          timeZone: hiddenListGameTimeZoneSchema.default('UTC'),
          // Starts the group's league with these lists to seal, in place of a game of its own.
          league: z.object({ id: idInput, seed: leagueSeed }).optional(),
        }),
        value,
      )
      if (league) {
        // A league plays its fixtures one on one, and a group runs one league at a time.
        // Its chess clock and dates are the league's own.
        if (
          (input.format ?? '1v1') !== '1v1' ||
          input.ownerPlays ||
          input.clockLimitMinutes !== null ||
          input.schedule.playsAt !== null ||
          input.schedule.sealBy !== null ||
          (await tx.db.groupLeagues.groupId.find(group.id))
        )
          return productJson('forbidden')
        await tx.db.groupLeagues.insert({
          id: league.id,
          groupId: group.id,
          seed: league.seed,
          createdAt,
          publishedAt: undefined,
          deadlines: undefined,
          remindedDeadlines: undefined,
          clockLimitMinutes: undefined,
        })
      } else
        for (const { game } of await hiddenListGameHosts(tx, group))
          if (game.supersededAt === undefined) await tx.db.hiddenListGames.eventId.update({ ...game, supersededAt: createdAt })
      await tx.db.hiddenListGames.insert({
        eventId: input.eventId,
        groupId: group.id,
        creatorId: input.ownerId,
        createdAt,
        timeZone,
        supersededAt: undefined,
        leagueId: league?.id,
      })
    }
    await tx.db.sealedEvents.insert({
      id: input.eventId,
      token: input.eventToken,
      format: input.format ?? undefined,
      rosterLimit: input.rosterLimit ?? undefined,
      allowances: JSON.stringify(input.allowances),
      rounds: input.rounds ?? undefined,
      pointsBudget: points.budget,
      playsAt: input.schedule.playsAt === null ? undefined : BigInt(input.schedule.playsAt),
      sealBy: input.schedule.sealBy === null ? undefined : BigInt(input.schedule.sealBy),
      createdAt,
      revealedAt: undefined,
      revealedBy: undefined,
      soloPoints: input.soloPoints ?? undefined,
      allyPoints: input.allyPoints ?? undefined,
      remindedAt: undefined,
      roundEndsAt: undefined,
      scheduleFirst: undefined,
      clockLimitMinutes: input.clockLimitMinutes ?? undefined,
      sharedPoints: input.sharedPoints || undefined,
      teamSize: input.teams?.size,
      teamScoring: input.teams?.scoring,
      sideLocks: undefined,
    })
    if (input.ownerPlays) await insertSealedEventEntry(tx, input.eventId, input.ownerId, 'accepted', input.now)
    await touchEventById(tx, input.eventId)
    return 'null'
  }
  const base = sealedEventCommandInput(z.object({ token: idInput, eventToken: z.string().max(MAX_ID_LENGTH).default('') }), value)
  const host = await namedHost(tx, base.token, base.eventToken)
  if (operation === 'join') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('join'),
        userId: idInput,
        now: sealedEventTimeInput,
        memberLimit: sealedEventMemberLimitInput,
      }),
      value,
    )
    if (!host) return productJson('missing')
    if (await pastHiddenListGame(tx, host)) return productJson('past')
    // A league's lists are joined by sealing one, which also enters the league.
    if (host.kind === 'group' && host.game.leagueId !== undefined) return productJson('closed')
    const { event } = host
    // Past the roster deadline a newcomer could never seal, so entry closes with it.
    if (event.revealedAt !== undefined || (event.sealBy !== undefined && BigInt(input.now) > event.sealBy)) return productJson('closed')
    const key = JSON.stringify([event.id, input.userId])
    const existing = await tx.db.sealedEventEntries.key.find(key)
    if (existing && existing.status !== 'rejected') return productJson(existing.status)
    if (host.kind === 'group' && !(await isGroupMember(tx, host.group.id, input.userId))) return productJson('members-only')
    const entries = (await sealedEventEntriesFor(tx, event.id)).filter((entry) => entry.status !== 'rejected')
    const accepted = entries.filter((entry) => entry.status === 'accepted').length
    const rules = hostEntryRules(host)
    if (sealedEventRegistrationFull(rules, accepted, entries.length, input.memberLimit)) return productJson('full')
    const organizers = await hostOrganizerIds(tx, host)
    const status = rules.admission === 'automatic' || organizers.includes(input.userId) ? 'accepted' : 'pending'
    if (existing) await tx.db.sealedEventEntries.key.update({ ...existing, status, joinedAt: BigInt(input.now), squadId: undefined })
    else await insertSealedEventEntry(tx, event.id, input.userId, status, input.now)
    await touchEvent(tx, host)
    return productJson(status === 'pending' ? { status, organizerIds: organizers } : status)
  }
  if (!host) return productJson(operation === 'reveal' ? { outcome: 'not-ready' } : 'missing')
  const { event } = host
  // `ownerId` names whoever acts: an organizer, or for sealing, revealing and battles, an entrant.
  const ownerId = sealedEventCommandInput(z.object({ ownerId: idInput }), value).ownerId
  const organizer = (await hostOrganizerIds(tx, host)).includes(ownerId)
  // A tournament's owner alone deletes it or chooses its admins; a hidden-list game's organizers are the group's.
  const ownerOnly = host.kind === 'tournament' && (operation === 'delete' || operation === 'set-admins')
  if (
    ownerOnly
      ? host.tournament.ownerId !== ownerId
      : ![
          'submit',
          'set-side',
          'set-team-disposition',
          'set-team-warlord',
          'create-battle',
          'reveal',
          'share-roster',
          'dismiss-roster-sharing',
          'drop',
          'check-in',
          'set-squad',
          'pick-squad',
        ].includes(operation) && !organizer
  )
    return productJson('forbidden')

  if ((await pastHiddenListGame(tx, host)) && !['delete', 'share-roster', 'dismiss-roster-sharing'].includes(operation))
    return productJson('past')
  const leagueId = host.kind === 'group' ? host.game.leagueId : undefined
  if (leagueId !== undefined && !LEAGUE_GAME_OPERATIONS.has(operation)) return productJson('forbidden')

  if (operation === 'set-admins') {
    if (host.kind !== 'tournament') return productJson('forbidden')
    const { tournament } = host
    const input = sealedEventCommandInput(
      z.object({ op: z.literal('set-admins'), userIds: z.array(idInput).max(SEALED_EVENT_ADMIN_MAX), now: sealedEventTimeInput }),
      value,
    )
    const userIds = [...new Set(input.userIds)]
    for (const userId of userIds)
      if (userId === tournament.ownerId || (await friendshipBetween(tx, tournament.ownerId, userId))?.acceptedAt === undefined)
        return productJson('not-friends')
    const current = await tx.db.tournamentAdmins.tournamentId.filter(tournament.id)
    for (const row of current) if (!userIds.includes(row.userId)) await tx.db.tournamentAdmins.key.delete(row.key)
    for (const userId of userIds) {
      if (current.some((row) => row.userId === userId)) continue
      await tx.db.tournamentAdmins.insert({
        key: JSON.stringify([tournament.id, userId]),
        tournamentId: tournament.id,
        userId,
        addedAt: BigInt(input.now),
      })
    }
    await touchEvent(tx, host)
    for (const row of current) await touchProduct(tx, row.userId, 'sealed-events')
    return productJson({ added: userIds.filter((userId) => !current.some((row) => row.userId === userId)) })
  }

  if (operation === 'update') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('update'),
        // Absent to leave a tournament's details as they stand; a hidden-list game has none.
        details: sealedEventDetailsInput.nullable().default(null),
        rule: sealedEventRuleInput.nullable().default(null),
        // Absent from an older client, which leaves the date and the roster deadline as they stand.
        schedule: sealedEventScheduleInput.optional(),
        // Absent from an older client, which leaves the chess clock as it stands.
        clockLimitMinutes: clockLimitMinutes.nullable().optional(),
      }),
      value,
    )
    const { details } = input
    if (details && (host.kind === 'group' || !details.name.trim())) return productJson('forbidden')
    if (
      leagueId !== undefined &&
      ((input.rule !== null && input.rule.format !== '1v1') ||
        (input.schedule && (input.schedule.playsAt !== null || input.schedule.sealBy !== null)) ||
        (input.clockLimitMinutes !== undefined && input.clockLimitMinutes !== null))
    )
      return productJson('forbidden')
    const entries = await sealedEventEntriesFor(tx, event.id)
    const accepted = entries.filter((entry) => entry.status === 'accepted').length
    const shapeChanged = input.rule !== null && (input.rule.format !== event.format || input.rule.rosterLimit !== event.rosterLimit)
    const pointsChanged =
      input.rule !== null &&
      ((input.rule.soloPoints !== undefined && input.rule.soloPoints !== (event.soloPoints ?? null)) ||
        (input.rule.allyPoints !== undefined && input.rule.allyPoints !== (event.allyPoints ?? null)) ||
        (input.rule.sharedPoints !== undefined && input.rule.sharedPoints !== (event.sharedPoints ?? false)))
    const teams = event.teamSize === undefined ? null : { size: event.teamSize, scoring: event.teamScoring ?? 'games' }
    const teamsChanged = input.rule?.teams !== undefined && JSON.stringify(input.rule.teams) !== JSON.stringify(teams)
    const rule =
      input.rule &&
      (shapeChanged ||
        pointsChanged ||
        teamsChanged ||
        (input.rule.rounds !== undefined && (input.rule.rounds ?? undefined) !== event.rounds) ||
        (input.rule.pointsBudget !== undefined &&
          sealedEventPointsBudget(input.rule.format, input.rule.rosterLimit, input.rule.pointsBudget)?.budget !== event.pointsBudget) ||
        (input.rule.allowances !== undefined && JSON.stringify(input.rule.allowances) !== JSON.stringify(sealedEventAllowances(event))))
        ? input.rule
        : null
    // Points per army and allowances stay open after sealing, as long as every sealed list still meets them; the format,
    // size, pairing and a duel's own total lock, since changing them unseats or reprices every list.
    const openAfterSealing =
      rule !== null &&
      !shapeChanged &&
      !teamsChanged &&
      (rule.rounds === undefined || (rule.rounds ?? undefined) === event.rounds) &&
      (rule.pointsBudget === undefined || (rule.pointsBudget ?? undefined) === event.pointsBudget)
    if (rule) {
      if (event.revealedAt !== undefined) return productJson('closed')
      if (!openAfterSealing && entries.some((entry) => entry.rosterSnapshot !== undefined)) return productJson('sealed')
    }
    const format = (rule?.format ?? event.format ?? null) as TableShape | null
    const playerLimit = details ? details.playerLimit : hostEntryRules(host).playerLimit
    if ((rule || playerLimit !== hostEntryRules(host).playerLimit) && event.revealedAt === undefined) {
      if (!sealedEventPlacesSeat(format, playerLimit)) return productJson('team-minimum')
      if (playerLimit !== null && playerLimit < accepted) return productJson('below-accepted')
    }
    if (rule) {
      const rounds = rule.rounds === undefined ? event.rounds : (rule.rounds ?? undefined)
      // Swiss rounds pair duels, and a group's game never plays them.
      if (rounds !== undefined && (host.kind === 'group' || rule.format !== '1v1')) return productJson('forbidden')
      const nextTeams = rule.teams === undefined ? teams : rule.teams
      if (nextTeams !== null && rounds === undefined) return productJson('forbidden')
      const points =
        rule.pointsBudget === undefined
          ? { budget: rule.format === '1v1' && rule.rosterLimit === event.rosterLimit ? event.pointsBudget : undefined }
          : sealedEventPointsBudget(rule.format, rule.rosterLimit, rule.pointsBudget)
      // Points per army belong to the format and size they were set for, so changing either drops ones left unsaid.
      const kept = rule.format === event.format && rule.rosterLimit === event.rosterLimit
      const soloPoints = rule.soloPoints === undefined ? (kept ? event.soloPoints : undefined) : (rule.soloPoints ?? undefined)
      const allyPoints = rule.allyPoints === undefined ? (kept ? event.allyPoints : undefined) : (rule.allyPoints ?? undefined)
      const sharedPoints = rule.sharedPoints === undefined ? (kept ? event.sharedPoints : undefined) : rule.sharedPoints || undefined
      if (!points || sealedEventArmyPointsError(rule.format, { soloPoints, allyPoints, sharedPoints })) return productJson('forbidden')
      const next = {
        ...event,
        format: rule.format,
        rosterLimit: rule.rosterLimit,
        allowances: rule.allowances === undefined ? event.allowances : JSON.stringify(rule.allowances),
        rounds,
        pointsBudget: points.budget,
        soloPoints,
        allyPoints,
        sharedPoints,
        teamSize: nextTeams?.size,
        teamScoring: nextTeams?.scoring,
      }
      if (!sealedListsFit(next, entries)) return productJson('misfit')
      await tx.db.sealedEvents.id.update(next)
      // Sizes and pairs follow the format and points; what lists may waive leaves them standing.
      if (rule.format !== event.format || rule.rosterLimit !== event.rosterLimit) {
        for (const entry of entries) await tx.db.sealedEventEntries.key.update({ ...entry, requiredLimit: undefined, teamId: undefined })
        // The sides players were held to are gone with the format, and no list is sealed for a hold to protect.
        await tx.db.sealedEvents.id.update({ ...next, sideLocks: undefined })
        await clearTeamPicks(tx, event.id)
      }
      // Teams were formed for the size they had, so a new size or none forms them again.
      if (nextTeams?.size !== teams?.size) {
        await clearSquads(tx, event.id)
        for (const { key } of entries) {
          const entry = (await tx.db.sealedEventEntries.key.find(key))!
          if (entry.squadId !== undefined) await tx.db.sealedEventEntries.key.update({ ...entry, squadId: undefined })
        }
      }
    }
    if (input.schedule) {
      // Read again, so a rule saved above is not written back over.
      const current = (await tx.db.sealedEvents.id.find(event.id))!
      await tx.db.sealedEvents.id.update({
        ...current,
        playsAt: input.schedule.playsAt === null ? undefined : BigInt(input.schedule.playsAt),
        sealBy: input.schedule.sealBy === null ? undefined : BigInt(input.schedule.sealBy),
      })
    }
    if (input.clockLimitMinutes !== undefined && input.clockLimitMinutes !== (event.clockLimitMinutes ?? null)) {
      await tx.db.sealedEvents.id.update({
        ...(await tx.db.sealedEvents.id.find(event.id))!,
        clockLimitMinutes: input.clockLimitMinutes ?? undefined,
      })
      await fixClocks(tx, event.id, input.clockLimitMinutes, ownerId)
    }
    let admitted: string[] = []
    if (details && host.kind === 'tournament') {
      await tx.db.tournaments.id.update({
        ...host.tournament,
        name: details.name,
        description: details.description,
        visibility: details.visibility,
        admission: details.admission,
        playerLimit: details.playerLimit ?? undefined,
      })
      if (details.admission === 'automatic' && host.tournament.admission === 'approval' && event.revealedAt === undefined)
        admitted = await admitWaiting(tx, entries, details.playerLimit, () => true)
    }
    await resolveEntryRequests(tx, host, admitted)
    await touchEvent(tx, host)
    return productJson({ admitted, ruleChanged: rule !== null })
  }
  if (operation === 'delete') {
    await deleteHost(tx, host)
    return productJson('deleted')
  }
  if (operation === 'pair-round') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('pair-round'),
        round: z.number().int().min(1).max(SWISS_ROUNDS_MAX),
        pairs: z.array(z.tuple([idInput, idInput.nullable()])).max(128),
      }),
      value,
    )
    if (event.revealedAt === undefined || event.rounds === undefined) return productJson('not-ready')
    const pairings = await roundPairings(tx, event.id)
    const latest = await latestSwissRound(tx, event)
    if (input.round !== latest + 1 || input.round > event.rounds) return productJson('stale')
    for (const pairing of pairings) if (pairing.round === latest && !(await pairingFinished(tx, pairing))) return productJson('not-ready')
    if (event.teamSize !== undefined && !(await squadRoundPaired(tx, { ...event, teamSize: event.teamSize }, latest)))
      return productJson('not-ready')
    // Every entrant who sealed a list and hasn't dropped sits at exactly one table, and at most one sits the round out; at
    // a team tournament every team does.
    const players =
      event.teamSize === undefined
        ? (await sealedEventEntriesFor(tx, event.id))
            .filter((entry) => entry.status === 'accepted' && entry.rosterSnapshot !== undefined && entry.droppedAt === undefined)
            .map((entry) => entry.userId)
        : [...(await squadMembers(tx, event.id)).keys()]
    const seated = input.pairs.flatMap(([a, b]) => (b === null ? [a] : [a, b]))
    if (
      seated.length !== players.length ||
      new Set(seated).size !== seated.length ||
      seated.some((id) => !players.includes(id)) ||
      input.pairs.filter(([, b]) => b === null).length > 1
    )
      return productJson('stale')
    await tx.db.sealedEvents.id.update({ ...event, roundEndsAt: undefined })
    for (const [index, [aId, bId]] of input.pairs.entries()) {
      const seat = { key: JSON.stringify([event.id, input.round, index + 1]), eventId: event.id, round: input.round, table: index + 1 }
      if (event.teamSize === undefined) await tx.db.roundPairings.insert({ ...seat, aId, bId: bId ?? undefined, battleId: undefined })
      else await tx.db.squadMatches.insert({ ...seat, aId, bId: bId ?? undefined })
    }
    await touchEvent(tx, host)
    return productJson('paired')
  }
  if (operation === 'set-squad') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('set-squad'),
        squad: z.union([
          z.object({ create: z.object({ id: idInput, name: z.string().trim().min(1).max(SQUAD_NAME_MAX_LENGTH) }) }),
          z.object({ join: idInput }),
          z.null(),
        ]),
        now: sealedEventTimeInput,
      }),
      value,
    )
    if (event.teamSize === undefined) return productJson('forbidden')
    if (event.revealedAt !== undefined) return productJson('closed')
    const entry = await tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, ownerId]))
    if (entry?.status !== 'accepted') return productJson('forbidden')
    const members = await squadMembers(tx, event.id)
    const joining = input.squad && 'join' in input.squad ? await tx.db.eventSquads.id.find(input.squad.join) : undefined
    if (input.squad && 'join' in input.squad) {
      if (joining?.eventId !== event.id) return productJson('missing')
      if (entry.squadId === joining.id) return productJson('set')
      if ((members.get(joining.id)?.length ?? 0) >= event.teamSize) return productJson('full')
    }
    const create = input.squad && 'create' in input.squad ? input.squad.create : null
    // Teams are told apart by name in every meeting and table, so two can't share one.
    const named = (name: string) => name.toLocaleLowerCase('en')
    if (create && (await tx.db.eventSquads.eventId.filter(event.id)).some((squad) => named(squad.name) === named(create.name)))
      return productJson('taken')
    const left = await leaveSquad(tx, entry)
    if (create) await tx.db.eventSquads.insert({ id: create.id, eventId: event.id, name: create.name, createdAt: BigInt(input.now) })
    const squadId = create?.id ?? joining?.id
    if (squadId) await tx.db.sealedEventEntries.key.update({ ...left, squadId })
    await touchEvent(tx, host)
    return productJson('set')
  }
  if (operation === 'pick-squad') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('pick-squad'),
        round: z.number().int().min(1).max(SWISS_ROUNDS_MAX),
        table: z.number().int().min(1).max(1024),
        step: z.number().int().min(0).max(64),
        userIds: z.array(idInput).min(1).max(2),
        // The team an organizer picks for when it can't, so one absent team never holds up the round.
        squadId: idInput.optional(),
      }),
      value,
    )
    const match = await tx.db.squadMatches.key.find(JSON.stringify([event.id, input.round, input.table]))
    const own = await tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, ownerId]))
    if (!match?.bId || event.teamSize === undefined) return productJson('missing')
    const inMatch = (id: string | undefined) => id === match.aId || id === match.bId
    const squadId =
      own?.status === 'accepted' && inMatch(own.squadId) ? own.squadId : organizer && inMatch(input.squadId) ? input.squadId : undefined
    if (squadId === undefined) return productJson('forbidden')
    const side = squadId === match.aId ? 0 : 1
    const members = await squadMembers(tx, event.id)
    const teams = [members.get(match.aId) ?? [], members.get(match.bId) ?? []] as const
    const { revealed, chosen } = revealedSquadPicks({ ...match, bId: match.bId }, await squadPickRows(tx, event.id, match))
    const state = squadPairing(teams, revealed)
    if (state.step?.index !== input.step) return productJson('stale')
    const refusal = squadPickRefusal(state, side, input.userIds)
    if (refusal) return productJson(refusal)
    const row = {
      key: JSON.stringify([event.id, match.round, match.table, squadId, input.step]),
      eventId: event.id,
      round: match.round,
      table: match.table,
      squadId,
      step: input.step,
      userIds: JSON.stringify(input.userIds),
    }
    // A team may change its mind until the other team has chosen too, which reveals both.
    if (chosen(row.squadId)) await tx.db.squadPicks.key.update(row)
    else await tx.db.squadPicks.insert(row)
    const other = chosen(side === 0 ? match.bId : match.aId)
    let seated = false
    if (other) {
      const paired = squadPairing(teams, [...revealed, side === 0 ? [input.userIds, other] : [other, input.userIds]])
      seated = !paired.step
      if (seated)
        for (const [index, [aId, bId]] of paired.games.entries()) {
          const seat = squadTables(match.table, event.teamSize).first + index
          await tx.db.roundPairings.insert({
            key: JSON.stringify([event.id, match.round, seat]),
            eventId: event.id,
            round: match.round,
            table: seat,
            aId,
            bId,
            battleId: undefined,
          })
        }
    }
    await touchEvent(tx, host)
    if (!other) return productJson('chosen')
    // Both teams hear that the step is out, so whoever chose first need not keep watching the page.
    return productJson({ outcome: seated ? 'seated' : 'revealed', recipientIds: [...teams[0], ...teams[1]] })
  }
  if (operation === 'set-tiebreak') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('set-tiebreak'), scheduleFirst: z.boolean() }), value)
    // Changing the order once results exist could hand a place to whoever asked for it.
    if (event.rounds === undefined || (await latestSwissRound(tx, event))) return productJson('closed')
    await tx.db.sealedEvents.id.update({ ...event, scheduleFirst: input.scheduleFirst || undefined })
    await touchEvent(tx, host)
    return productJson('set')
  }
  if (operation === 'set-round-timer') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('set-round-timer'), endsAt: sealedEventTimeInput.nullable() }), value)
    if (event.rounds === undefined || event.revealedAt === undefined) return productJson('not-ready')
    await tx.db.sealedEvents.id.update({
      ...event,
      roundEndsAt: input.endsAt === null ? undefined : BigInt(input.endsAt),
    })
    await touchEvent(tx, host)
    return productJson('set')
  }
  if (operation === 'swap-seats') {
    const tableNumber = z.number().int().min(1).max(1024)
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('swap-seats'),
        players: z.tuple([idInput, idInput]),
        expected: z
          .object({ round: z.number().int().min(1).max(SWISS_ROUNDS_MAX), tables: z.tuple([tableNumber, tableNumber]) })
          .optional(),
      }),
      value,
    )
    // A team tournament's tables come from its teams' pairing process, which nobody else overrides.
    if (event.teamSize !== undefined) return productJson('forbidden')
    const pairings = await roundPairings(tx, event.id)
    const latest = Math.max(0, ...pairings.map((pairing) => pairing.round))
    const current = pairings.filter((pairing) => pairing.round === latest)
    const [one, two] = input.players.map((id) => current.find((pairing) => pairing.aId === id || pairing.bId === id))
    if (!one || !two || input.players[0] === input.players[1] || one === two) return productJson('stale')
    if (
      input.expected &&
      (input.expected.round !== latest || input.expected.tables[0] !== one.table || input.expected.tables[1] !== two.table)
    )
      return productJson('stale')
    if (one.battleId !== undefined || two.battleId !== undefined) return productJson('started')
    const swapped = (pairing: RowOf<typeof schema.roundPairings>, from: string, to: string) => ({
      ...pairing,
      aId: pairing.aId === from ? to : pairing.aId,
      bId: pairing.bId === from ? to : pairing.bId,
    })
    await tx.db.roundPairings.key.update(swapped(one, input.players[0], input.players[1]))
    await tx.db.roundPairings.key.update(swapped(two, input.players[1], input.players[0]))
    // A table's layouts depend on its armies, so a new pair chooses again.
    for (const seat of [one, two]) await tx.db.eventBattlefields.key.delete(JSON.stringify([event.id, seat.round, seat.table]))
    await touchEvent(tx, host)
    return productJson('swapped')
  }
  if (operation === 'set-battlefield') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('set-battlefield'),
        round: z.number().int().min(0).max(SWISS_ROUNDS_MAX),
        table: z.number().int().min(0).max(1024),
        battlefield: z.object({ patternId: idInput, terrainLayoutId: idInput }).nullable(),
        expectedPlayers: z.array(idInput).max(2).optional(),
      }),
      value,
    )
    if (event.revealedAt === undefined) return productJson('not-ready')
    const pairing =
      event.rounds === undefined
        ? undefined
        : (await roundPairings(tx, event.id)).find((row) => row.round === input.round && row.table === input.table)
    const hasTable = event.rounds === undefined ? input.round === 0 && input.table === 0 : pairing?.bId !== undefined
    if (!hasTable) return productJson('stale')
    if (
      input.expectedPlayers &&
      (!pairing?.bId ||
        input.expectedPlayers.length !== 2 ||
        !input.expectedPlayers.includes(pairing.aId) ||
        !input.expectedPlayers.includes(pairing.bId))
    )
      return productJson('stale')
    const battleIds =
      event.rounds === undefined
        ? (await tx.db.eventBattles.eventId.filter(event.id)).map(({ battleId }) => battleId)
        : pairing?.battleId
          ? [pairing.battleId]
          : []
    const command = input.battlefield && { kind: 'fix-battlefield' as const, ...input.battlefield }
    const battles: ({ battleId: string } & Awaited<ReturnType<typeof battleState>>)[] = []
    for (const battleId of battleIds) battles.push({ battleId, ...(await battleState(tx, battleId)) })
    // Clearing has no command to send a battle, so a table already sat down at keeps a battlefield.
    if (battles.some(({ state }) => state.status !== 'setup' || !command)) return productJson('started')
    if (command) for (const battle of battles) await appendOrganizerCommand(tx, battle, ownerId, command)
    const key = JSON.stringify([event.id, input.round, input.table])
    const row = command && { key, eventId: event.id, round: input.round, table: input.table, ...input.battlefield! }
    if (!row) await tx.db.eventBattlefields.key.delete(key)
    else if (await tx.db.eventBattlefields.key.find(key)) await tx.db.eventBattlefields.key.update(row)
    else await tx.db.eventBattlefields.insert(row)
    await touchEvent(tx, host)
    return productJson('set')
  }
  if (operation === 'share-roster' || operation === 'dismiss-roster-sharing') {
    const current = await sealedEventRosterSharingState(tx, event, ownerId)
    if (!current) return productJson('unavailable')
    if (operation === 'share-roster') {
      const input = sealedEventCommandInput(
        z.object({
          submittedAt: sealedEventTimeInput,
          now: sealedEventTimeInput,
          rosterId: idInput,
        }),
        value,
      )
      if (current.state.submittedAt !== input.submittedAt || current.roster.id !== input.rosterId) return productJson('stale')
      if (current.roster.visibility !== 'public')
        await updateOwnedRoster(tx, current.roster.id, ownerId, BigInt(input.now), { visibility: 'public' })
    } else if (!current.roster.sharingDeclined) await tx.db.rosters.id.update({ ...current.roster, sharingDeclined: true })
    await touchProduct(tx, ownerId, 'sealed-events', 'rosters')
    return productJson((await sealedEventRosterSharingState(tx, event, ownerId))!.state)
  }
  if (operation === 'admit') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('admit'), userIds: z.array(idInput).max(128) }), value)
    if (event.revealedAt !== undefined) return productJson('closed')
    const chosen = new Set(input.userIds)
    const admitted = await admitWaiting(tx, await sealedEventEntriesFor(tx, event.id), hostEntryRules(host).playerLimit, (entry) =>
      chosen.has(entry.userId),
    )
    if (admitted.length) await touchEvent(tx, host)
    await resolveEntryRequests(tx, host, admitted)
    return productJson({ admitted })
  }
  if (operation === 'add') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('add'),
        userIds: z.array(idInput).min(1).max(128),
        memberLimit: sealedEventMemberLimitInput,
        now: sealedEventTimeInput,
      }),
      value,
    )
    if (event.revealedAt !== undefined) return productJson('closed')
    const userIds = [...new Set(input.userIds)]
    // A tournament seats the organizer's friends, as a battle does; a hidden-list game, the group's members.
    for (const userId of userIds)
      if (
        host.kind === 'group'
          ? !(await isGroupMember(tx, host.group.id, userId))
          : userId === ownerId || (await friendshipBetween(tx, ownerId, userId))?.acceptedAt === undefined
      )
        return productJson(host.kind === 'group' ? 'not-members' : 'not-friends')
    const entries = await sealedEventEntriesFor(tx, event.id)
    const current = new Map(entries.map((entry) => [entry.userId, entry]))
    const added = userIds.filter((userId) => current.get(userId)?.status !== 'accepted')
    const accepted = entries.filter((entry) => entry.status === 'accepted').length + added.length
    const returning = added.filter((userId) => current.get(userId)?.status === 'pending').length
    const active = entries.filter((entry) => entry.status !== 'rejected').length + added.length - returning
    const { playerLimit } = hostEntryRules(host)
    if ((playerLimit !== null && accepted > playerLimit) || active > input.memberLimit) return productJson('full')
    for (const userId of added) {
      const existing = current.get(userId)
      if (existing) await tx.db.sealedEventEntries.key.update({ ...existing, status: 'accepted', joinedAt: BigInt(input.now) })
      else await insertSealedEventEntry(tx, event.id, userId, 'accepted', input.now)
    }
    if (added.length) await touchEvent(tx, host)
    await resolveEntryRequests(tx, host, added)
    return productJson({ added })
  }
  if (operation === 'moderate') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('moderate'),
        userId: idInput,
        status: z.enum(['accepted', 'rejected']),
        memberLimit: sealedEventMemberLimitInput,
      }),
      value,
    )
    if (event.revealedAt !== undefined) return productJson('closed')
    const entry = await tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))
    if (!entry) return productJson('missing')
    const entries = await sealedEventEntriesFor(tx, event.id)
    if (input.status === 'accepted' && entry.status !== 'accepted') {
      const { playerLimit } = hostEntryRules(host)
      if (playerLimit !== null && entries.filter((row) => row.status === 'accepted').length >= playerLimit) return productJson('full')
      if (entry.status === 'rejected' && entries.filter((row) => row.status !== 'rejected').length >= input.memberLimit)
        return productJson('full')
    }
    // Losing a member clears the partner's list, which the member read; a doubles partner also waits for a new size.
    const resealIds =
      input.status === 'rejected'
        ? await unsealAllies(tx, entry, { teamId: undefined, ...(event.format === '2v2' ? { requiredLimit: undefined } : {}) })
        : []
    if (input.status === 'rejected')
      await tx.db.sealedEventEntries.key.update({
        ...(await leaveSquad(tx, entry)),
        status: input.status,
        teamId: undefined,
        requiredLimit: undefined,
        ...UNSEALED,
      })
    else await tx.db.sealedEventEntries.key.update({ ...entry, status: input.status })
    await touchEvent(tx, host)
    await resolveEntryRequests(tx, host, [input.userId])
    if (input.status === 'rejected') return productJson({ rejected: entry.status !== 'rejected', resealIds })
    return productJson(entry.status !== 'accepted' ? 'admitted' : 'updated')
  }
  if (operation === 'assign-limit') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('assign-limit'),
        userId: idInput,
        requiredLimit: sealedEventRosterLimitInput,
      }),
      value,
    )
    if (event.revealedAt !== undefined) return productJson('closed')
    if (event.format !== '2v1') return productJson('wrong-format')
    if (input.requiredLimit !== event.rosterLimit && input.requiredLimit !== alliedSealedEventRosterLimit(event.rosterLimit ?? 0))
      return productJson('wrong-limit')
    const entry = await tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))
    if (!entry || entry.status !== 'accepted') return productJson('missing')
    const resealIds = entry.requiredLimit !== input.requiredLimit && entry.rosterSnapshot !== undefined ? [entry.userId] : []
    if (entry.requiredLimit !== input.requiredLimit) {
      // A new size takes the entrant out of any allied pair; the partner stays allied and waits for another.
      resealIds.push(...(await unsealAllies(tx, entry, { teamId: undefined })))
      await tx.db.sealedEventEntries.key.update({
        ...entry,
        requiredLimit: input.requiredLimit,
        teamId: undefined,
        ...UNSEALED,
      })
      await touchEvent(tx, host)
    }
    return productJson({ resealIds })
  }
  if (operation === 'assign-team') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('assign-team'),
        userIds: z.array(idInput).min(1).max(2),
        teamId: idInput,
      }),
      value,
    )
    if (event.revealedAt !== undefined) return productJson('closed')
    if ((event.format !== '2v2' && event.format !== '2v1') || event.rosterLimit === undefined) return productJson('wrong-format')
    const userIds = [...new Set(input.userIds)]
    const entries = await sealedEventEntriesFor(tx, event.id)
    const targets = entries.filter((entry) => userIds.includes(entry.userId) && entry.status === 'accepted')
    if (targets.length !== userIds.length) return productJson('missing')
    const previousTeamId = targets[0]?.teamId
    if (userIds.length === 2 && previousTeamId && targets.every((entry) => entry.teamId === previousTeamId))
      return productJson({ resealIds: [] })
    const oldTeams = new Set(targets.map((entry) => entry.teamId).filter((id) => id !== undefined))
    const affected = entries.filter((entry) => userIds.includes(entry.userId) || (entry.teamId && oldTeams.has(entry.teamId)))
    await clearTeamPicks(tx, event.id, oldTeams)
    if (event.format === '2v1') {
      // An allied list stands on its own, so pairing keeps it unless the entrant was solo and needs a smaller one, or
      // leaves an ally who has read it.
      const allied = alliedSealedEventRosterLimit(event.rosterLimit)
      const paired = userIds.length === 2 ? userIds : []
      const unsealed = affected.filter(
        (entry) => entry.teamId !== undefined || (paired.includes(entry.userId) && entry.requiredLimit !== allied),
      )
      for (const entry of affected) {
        const pairing = paired.includes(entry.userId)
        await tx.db.sealedEventEntries.key.update({
          ...entry,
          teamId: pairing ? input.teamId : undefined,
          ...(pairing ? { requiredLimit: allied } : {}),
          ...(unsealed.includes(entry) ? UNSEALED : {}),
        })
      }
      await touchEvent(tx, host)
      const resealIds = unsealed.filter((entry) => entry.rosterSnapshot !== undefined).map((entry) => entry.userId)
      return productJson({ resealIds })
    }
    const resealIds = affected.filter((entry) => entry.rosterSnapshot !== undefined).map((entry) => entry.userId)
    for (const entry of affected)
      await tx.db.sealedEventEntries.key.update({
        ...entry,
        teamId: undefined,
        requiredLimit: undefined,
        ...UNSEALED,
      })
    if (userIds.length === 2)
      for (const entry of targets)
        await tx.db.sealedEventEntries.key.update({
          ...entry,
          teamId: input.teamId,
          requiredLimit: alliedSealedEventRosterLimit(event.rosterLimit),
          ...UNSEALED,
        })
    await touchEvent(tx, host)
    return productJson({ resealIds })
  }
  if (operation === 'set-side') {
    const input = sealedEventCommandInput(
      z.object({ op: z.literal('set-side'), side: z.enum(HIDDEN_LIST_GAME_SIDES).nullable(), now: sealedEventTimeInput }),
      value,
    )
    // A group's players take their own seats; a tournament's organizer sizes and pairs its entrants.
    if (host.kind !== 'group') return productJson('forbidden')
    if (event.revealedAt !== undefined || (event.sealBy !== undefined && BigInt(input.now) > event.sealBy)) return productJson('closed')
    if (!(await isGroupMember(tx, host.group.id, ownerId))) return productJson('members-only')
    const key = JSON.stringify([event.id, ownerId])
    const entry = await tx.db.sealedEventEntries.key.find(key)
    if (input.side === null) {
      if (!entry) return productJson('updated')
      await holdToSide(tx, event, entry)
      if (entry.teamId) await clearTeamPicks(tx, event.id, new Set([entry.teamId]))
      await tx.db.sealedEventEntries.key.delete(key)
      await touchEvent(tx, host)
      return productJson('updated')
    }
    const seat = hiddenListGameSeat(event.format, event.rosterLimit, input.side)
    if (!seat) return productJson('wrong-format')
    if (entry && entry.teamId === seat.teamId && entry.requiredLimit === seat.requiredLimit) return productJson('updated')
    const held = await heldSide(tx, event, ownerId, entry ?? undefined)
    if (held !== undefined && held !== seat.teamId) return productJson('side-locked')
    const taken = (await sealedEventEntriesFor(tx, event.id)).filter(
      (row) =>
        row.userId !== ownerId && row.status === 'accepted' && row.teamId === seat.teamId && row.requiredLimit === seat.requiredLimit,
    ).length
    if (taken >= seat.places) return productJson('full')
    // Both sides' Force Disposition and Warlord picks were made for the old line-up, so each side chooses again.
    await clearTeamPicks(tx, event.id, new Set([entry?.teamId, seat.teamId].filter((id): id is string => id !== undefined)))
    if (!entry) await insertSealedEventEntry(tx, event.id, ownerId, 'accepted', input.now)
    const current = (await tx.db.sealedEventEntries.key.find(key))!
    await tx.db.sealedEventEntries.key.update({
      ...current,
      status: 'accepted',
      teamId: seat.teamId,
      requiredLimit: seat.requiredLimit,
      // A list sealed for another seat may not fit this one, so it is sealed again.
      ...UNSEALED,
    })
    await touchEvent(tx, host)
    return productJson('updated')
  }
  if (operation === 'submit') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('submit'),
        userId: idInput,
        rosterId: idInput,
        rosterName: z.string().max(100),
        rosterLimit: z.number().int().nonnegative().max(10_000).nullable(),
        rosterUpdatedAt: sealedEventTimeInput,
        snapshot: z.string().min(1).max(1_000_000),
        now: sealedEventTimeInput,
      }),
      value,
    )
    // In a hidden-list game sealing a list is how a member takes part, so the first seal also enters them.
    if (
      host.kind === 'group' &&
      event.revealedAt === undefined &&
      !(await tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))) &&
      (await isGroupMember(tx, host.group.id, input.userId))
    )
      await insertSealedEventEntry(tx, event.id, input.userId, 'accepted', input.now)
    const entry = await tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))
    // After the reveal only a list an organizer unsealed is replaced; one never sealed would answer every list it shows.
    if (
      !entry ||
      entry.status !== 'accepted' ||
      (event.revealedAt !== undefined && (entry.rosterSnapshot !== undefined || entry.unsealedAt === undefined))
    )
      return productJson({ outcome: 'missing' })
    // The deadline closes sealing until the reveal.
    if (event.revealedAt === undefined && event.sealBy !== undefined && BigInt(input.now) > event.sealBy)
      return productJson({ outcome: 'past-deadline' })
    const requiredLimit = requiredSealedEventRosterLimit(
      (event.format ?? null) as TableShape | null,
      event.rosterLimit ?? null,
      entry.requiredLimit ?? null,
      entry.teamId ?? null,
    )
    const team = event.format === '2v1' || event.format === '2v2'
    if (team && requiredLimit === null) return productJson({ outcome: 'unassigned' })
    if (!team && requiredLimit !== null && input.rosterLimit !== requiredLimit) return productJson({ outcome: 'wrong-limit' })
    const submitted = rosterSnapshotOrNull(input.snapshot)
    if (!submitted) return productJson({ outcome: 'missing' })
    const allowances = sealedEventAllowances(event)
    if (!sealedEventWarlordWaived(submitted, allowances) && !sealedEventWarlordValid(submitted))
      return productJson({ outcome: 'invalid-warlords', format: event.format ?? null })
    const refusal = sealedEventAllowanceRefusal(submitted, allowances)
    if (refusal) return productJson({ outcome: 'disallowed', message: refusal })
    if (event.pointsBudget !== undefined && (submitted.built?.pointsBudget ?? submitted.built?.limit) !== event.pointsBudget)
      return productJson({ outcome: 'wrong-budget', pointsBudget: event.pointsBudget })
    if (!team && submitted.built && !withinArmyPoints(submitted.built, pointsBudgetOf(submitted.built)))
      return productJson({ outcome: 'over-points', points: pointsBudgetOf(submitted.built) })
    const teammate =
      entry.teamId === undefined
        ? undefined
        : (await sealedEventEntriesFor(tx, event.id)).find(
            (row) => row.userId !== input.userId && row.teamId === entry.teamId && row.status === 'accepted',
          )
    if (team) {
      if (!submitted.built) return productJson({ outcome: 'wrong-limit' })
      const partner = rosterSnapshotOrNull(teammate?.rosterSnapshot)?.built ?? null
      const seat = teamSeatRefusal(event, entry, submitted.built, partner)
      if (seat.refusal === 'wrong-limit') return productJson({ outcome: 'wrong-limit' })
      if (seat.refusal === 'over-points') return productJson({ outcome: 'over-points', points: seat.points })
      // Allies bring lists saved to the same points total, so the first to seal sets it for the other, unless they share points.
      if (
        partner &&
        !sealedEventSharesPoints(eventPoints(event), { requiredLimit: entry.requiredLimit ?? null }) &&
        pointsBudgetOf(partner) !== pointsBudgetOf(submitted.built)
      )
        return productJson({ outcome: 'ally-mismatch', pointsBudget: pointsBudgetOf(partner) })
    }
    if (event.format === '2v2' && !teammate) return productJson({ outcome: 'unassigned' })
    // After reveal the pair's card is fixed, so a replacement list must leave it one the pair still offers.
    const pick =
      event.revealedAt !== undefined && entry.teamId
        ? await tx.db.sealedEventTeams.key.find(JSON.stringify([event.id, entry.teamId]))
        : undefined
    if (pick) {
      const partner = rosterSnapshotOrNull(teammate?.rosterSnapshot)
      if (partner && !teamDispositionChoices([submitted, partner]).includes(pick.disposition))
        return productJson({ outcome: 'disposition-dropped', disposition: pick.disposition })
    }
    const saved = await tx.db.rosters.id.find(input.rosterId)
    if (
      !saved ||
      (saved.userId !== input.userId && !(await activeLoan(tx, saved.id, input.userId))) ||
      saved.updatedAt !== BigInt(input.rosterUpdatedAt) ||
      (requiredLimit !== null && saved.limit !== (team ? submitted.built?.limit : requiredLimit))
    )
      return productJson({ outcome: 'missing' })
    // Sealing a list for a league's draft is how a member joins it.
    if (leagueId !== undefined && event.revealedAt === undefined) {
      const key = leaguePlayerKey(leagueId, input.userId)
      if (!(await tx.db.groupLeaguePlayers.key.find(key))) {
        if ((await leaguePlayers(tx, leagueId)).length >= GROUP_LEAGUE_PLAYERS_MAX) return productJson({ outcome: 'full' })
        await tx.db.groupLeaguePlayers.insert({ key, leagueId, userId: input.userId, joinedAt: BigInt(input.now), withdrawn: false })
      }
    }
    await tx.db.sealedEventEntries.key.update({
      ...entry,
      rosterId: input.rosterId,
      rosterName: input.rosterName,
      rosterSnapshot: input.snapshot,
      submittedAt: BigInt(input.now),
      unsealedAt: undefined,
    })
    await touchEvent(tx, host)
    await resolveNotices(
      tx,
      [input.userId],
      async (notice) => SEAL_NOTICE_KINDS.has(notice.kind) && (await noticeAboutEvent(tx, notice, host)),
    )
    return productJson({ outcome: 'sealed', format: event.format ?? null, requiredLimit })
  }
  if (operation === 'set-team-disposition' || operation === 'set-team-warlord') {
    const warlord = operation === 'set-team-warlord'
    const choice = warlord
      ? sealedEventCommandInput(z.object({ op: z.literal(operation), userId: idInput, now: sealedEventTimeInput }), value).userId
      : sealedEventCommandInput(
          z.object({ op: z.literal(operation), disposition: z.string().min(1).max(64), now: sealedEventTimeInput }),
          value,
        ).disposition
    if (event.revealedAt !== undefined) return productJson({ outcome: 'closed' })
    const entry = await tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, ownerId]))
    if (!entry || entry.status !== 'accepted' || !entry.teamId) return productJson({ outcome: 'missing' })
    const team = (await eventTeams(tx, event.id, await sealedEventEntriesFor(tx, event.id))).find(
      (candidate) => candidate.id === entry.teamId,
    )
    if (!team || !(warlord ? team.warlordChoices : team.choices).includes(choice)) return productJson({ outcome: 'not-offered' })
    if (warlord) await setTeamWarlord(tx, event.id, team.id, choice)
    else await setTeamPick(tx, event.id, team.id, choice)
    await touchEvent(tx, host)
    return productJson({ outcome: 'chosen' })
  }
  if (operation === 'reveal') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('reveal'), now: sealedEventTimeInput }), value)
    if (event.revealedAt !== undefined) return productJson({ outcome: 'not-ready' })
    const actor = await tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, ownerId]))
    if (!mayRevealSealedEvent(organizer, actor ? { status: actor.status as SealedEventEntryStatus } : null, host.kind === 'tournament'))
      return productJson({ outcome: 'forbidden' })
    const revealed = await revealSealedEvent(tx, event, input.now, ownerId)
    if (revealed.outcome === 'revealed') await touchEvent(tx, host)
    return productJson(revealed)
  }
  if (operation === 'unseal') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('unseal'), userId: idInput }), value)
    if (event.revealedAt === undefined) return productJson('not-revealed')
    const entry = await tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))
    if (!entry || entry.status !== 'accepted' || entry.rosterSnapshot === undefined) return productJson('missing')
    await tx.db.sealedEventEntries.key.update({ ...entry, ...UNSEALED, unsealedAt: nowMs(tx) })
    // A table's layouts depend on its armies, so a table yet to sit down chooses again around the replacement.
    const tables =
      event.rounds === undefined
        ? [{ round: 0, table: 0 }]
        : (await roundPairings(tx, event.id)).filter(
            ({ aId, bId, battleId }) => !battleId && (aId === input.userId || bId === input.userId),
          )
    for (const seat of tables) await tx.db.eventBattlefields.key.delete(JSON.stringify([event.id, seat.round, seat.table]))
    await touchEvent(tx, host)
    return productJson('unsealed')
  }
  if (operation === 'remind') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('remind'), now: sealedEventTimeInput }), value)
    const remindedAt = event.remindedAt === undefined ? null : safeNumber(event.remindedAt)
    if (!mayRemindSealedEvent(remindedAt, input.now)) return productJson({ outcome: 'too-soon', remindedAt })
    const recipientIds = sealedEventReminderRecipients(
      {
        revealedAt: event.revealedAt === undefined ? null : safeNumber(event.revealedAt),
        sealBy: event.sealBy === undefined ? null : safeNumber(event.sealBy),
      },
      (await sealedEventEntriesFor(tx, event.id)).map((entry) => ({
        userId: entry.userId,
        status: entry.status as SealedEventEntryStatus,
        submitted: entry.rosterSnapshot !== undefined,
      })),
      input.now,
    ).filter((userId) => userId !== ownerId)
    if (!recipientIds.length) return productJson({ outcome: 'nobody' })
    await tx.db.sealedEvents.id.update({ ...event, remindedAt: BigInt(input.now) })
    await touchEvent(tx, host)
    return productJson({ outcome: 'reminded', recipientIds })
  }
  if (operation === 'check-in' || operation === 'drop-no-shows') {
    if (event.revealedAt === undefined || event.rounds === undefined || (await latestSwissRound(tx, event))) return productJson('closed')
    if (operation === 'check-in') {
      const input = sealedEventCommandInput(
        z.object({ op: z.literal('check-in'), userId: idInput, checkedIn: z.boolean(), now: sealedEventTimeInput }),
        value,
      )
      if (input.userId !== ownerId && !organizer) return productJson('forbidden')
      const entry = await tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))
      if (!entry || entry.status !== 'accepted' || entry.droppedAt !== undefined) return productJson('missing')
      await tx.db.sealedEventEntries.key.update({ ...entry, checkedInAt: input.checkedIn ? BigInt(input.now) : undefined })
    } else {
      // A team plays with every player it formed with, so nobody drops out of one.
      if (event.teamSize !== undefined) return productJson('closed')
      const input = sealedEventCommandInput(
        z.object({
          op: z.literal('drop-no-shows'),
          now: sealedEventTimeInput,
          expectedUserIds: z.array(idInput).max(SEALED_EVENT_MEMBER_MAX).optional(),
        }),
        value,
      )
      const noShows = (await sealedEventEntriesFor(tx, event.id)).filter(
        (entry) =>
          entry.status === 'accepted' &&
          entry.rosterSnapshot !== undefined &&
          entry.droppedAt === undefined &&
          entry.checkedInAt === undefined,
      )
      const expected = input.expectedUserIds?.sort()
      if (expected) {
        const actual = noShows.map(({ userId }) => userId).sort()
        if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) return productJson('stale')
      }
      for (const entry of noShows) await tx.db.sealedEventEntries.key.update({ ...entry, droppedAt: BigInt(input.now) })
    }
    await touchEvent(tx, host)
    return productJson('ok')
  }
  if (operation === 'drop') {
    const input = sealedEventCommandInput(z.object({ op: z.literal('drop'), userId: idInput, now: sealedEventTimeInput }), value)
    // An entrant withdraws only themselves; dropping anyone else takes an organizer.
    if (input.userId !== ownerId && !organizer) return productJson('forbidden')
    if (event.revealedAt === undefined || event.rounds === undefined || event.teamSize !== undefined) return productJson('closed')
    const entry = await tx.db.sealedEventEntries.key.find(JSON.stringify([event.id, input.userId]))
    if (!entry || entry.status !== 'accepted' || entry.droppedAt !== undefined) return productJson('missing')
    await tx.db.sealedEventEntries.key.update({ ...entry, droppedAt: BigInt(input.now) })
    // A battle still going at their table stays, but no longer decides it: the opponent takes the table as a bye.
    for (const pairing of await roundPairings(tx, event.id))
      if (pairing.battleId !== undefined && (pairing.aId === input.userId || pairing.bId === input.userId)) {
        const battle = await tx.db.battles.id.find(pairing.battleId)
        if (!battle || (await finishedAt(tx, pairing.battleId)) === null)
          await tx.db.roundPairings.key.update({ ...pairing, battleId: undefined })
      }
    await touchEvent(tx, host)
    return productJson('dropped')
  }
  if (operation === 'create-battle') {
    const input = sealedEventCommandInput(
      z.object({
        op: z.literal('create-battle'),
        id: idInput,
        battleToken: idInput,
        userId: idInput,
        allyIds: z.array(idInput).max(3),
        opponentIds: z.array(idInput).min(1).max(3),
        initialCommands: z.array(commandSchema).max(1_000),
        now: sealedEventTimeInput,
        expectedEntries: z.array(z.object({ userId: idInput, snapshot: z.string().max(1_000_000) })).max(128),
        pairingKey: z
          .string()
          .max(MAX_ID_LENGTH * 2)
          .optional(),
        fixtureKey: z
          .string()
          .max(MAX_ID_LENGTH * 2)
          .optional(),
      }),
      value,
    )
    if (event.revealedAt === undefined) return productJson(false)
    // A revealed game still lists a player who has since left the group, who no longer starts its battles.
    if (host.kind === 'group' && !(await isGroupMember(tx, host.group.id, ownerId))) return productJson(false)
    // A league's sealed lists play only its fixtures, and each counts for its group as any fixture does.
    const counts = host.kind === 'group' && leagueId !== undefined ? { kind: 'set-battle-group' as const, groupId: host.group.id } : null
    const initialCommands = counts ? [counts, ...input.initialCommands] : input.initialCommands
    const opened =
      leagueId === undefined
        ? undefined
        : input.fixtureKey === undefined
          ? null
          : await openFixture(tx, input.fixtureKey, { ...input, guestNames: [], initialCommands })
    if (opened === null || (opened && opened.league.id !== leagueId)) return productJson(false)
    // A Swiss tournament plays only the tables its organizer paired, each once.
    const pairing = input.pairingKey ? await tx.db.roundPairings.key.find(input.pairingKey) : undefined
    if (event.rounds !== undefined) {
      const latest = Math.max(0, ...(await roundPairings(tx, event.id)).map((row) => row.round))
      const players = new Set([pairing?.aId, pairing?.bId])
      if (
        !pairing ||
        pairing.eventId !== event.id ||
        pairing.round !== latest ||
        pairing.battleId !== undefined ||
        (await pairingFinished(tx, pairing)) ||
        !players.has(input.userId) ||
        !players.has(input.opponentIds[0]) ||
        input.opponentIds.length !== 1 ||
        input.allyIds.length
      )
        return productJson(false)
    }
    const seatIds = [input.userId, ...input.allyIds, ...input.opponentIds]
    if (seatIds.length > 4 || new Set(seatIds).size !== seatIds.length) return productJson(false)
    const entries = (await sealedEventEntriesFor(tx, event.id)).filter(
      (entry) =>
        entry.status === 'accepted' &&
        entry.rosterSnapshot !== undefined &&
        (event.format === '2v2' || event.format === '2v1' || seatIds.includes(entry.userId)),
    )
    if (
      entries.length !== input.expectedEntries.length ||
      entries.some(
        (entry, index) =>
          entry.userId !== input.expectedEntries[index]?.userId || entry.rosterSnapshot !== input.expectedEntries[index]?.snapshot,
      )
    )
      return productJson(false)
    if (seatIds.some((id) => !entries.some((entry) => entry.userId === id))) return productJson(false)
    const seats = [
      { id: input.userId, side: 0 },
      ...input.allyIds.map((id) => ({ id, side: 0 })),
      ...input.opponentIds.map((id) => ({ id, side: 1 })),
    ]
    await insertBattle(
      tx,
      { id: input.id, token: input.battleToken, now: input.now, by: input.userId, seats },
      initialCommands,
      (state, command) =>
        command.kind === 'set-battle-group' && command !== counts
          ? 'a group is chosen during setup'
          : validate(state, input.userId, command, command.kind === 'fix-battlefield' || command.kind === 'fix-clock'),
    )
    // A fixture's battle belongs to its league, which frees the fixture again if the battle is deleted.
    await tx.db.eventBattles.insert({ battleId: input.id, eventId: opened?.league.id ?? event.id })
    // The server built the battle's clock from an earlier read, so the event's limit now is the one that holds.
    await fixClock(tx, input.id, (opened ? opened.league.clockLimitMinutes : event.clockLimitMinutes) ?? null, input.userId)
    if (opened) {
      await tx.db.roundPairings.key.update({ ...opened.fixture, battleId: input.id })
      await indexGroupBattle(tx, input.id)
    }
    if (pairing && event.rounds !== undefined) await tx.db.roundPairings.key.update({ ...pairing, battleId: input.id })
    await touchEvent(tx, host)
    return productJson(true)
  }
  throw new SenderError('Unknown sealed event command')
}

// A function, not a table built at load time, so the barrel's import cycle never reads an action before its chunk loads.
export function syncProductActions() {
  return {
    create_battle: createBattleIn,
    remove_battle: removeBattleIn,
    request_friend: requestFriendIn,
    accept_friend: acceptFriendIn,
    reject_friend: rejectFriendIn,
    remove_friend: removeFriendIn,
    replace_friend_invite: replaceFriendInviteIn,
    cancel_friend_invite: cancelFriendInviteIn,
    accept_friend_invite: acceptFriendInviteIn,
    update_onboarding: updateOnboardingIn,
    add_to_collection: addToCollectionIn,
    remove_from_collection: removeFromCollectionIn,
    set_collection_models: setCollectionModelsIn,
    set_collection_progress: setCollectionProgressIn,
    set_collection_counts_as: setCollectionCountsAsIn,
    set_collection_wanted: setCollectionWantedIn,
    add_favourite_faction: addFavouriteFactionIn,
    remove_favourite_faction: removeFavouriteFactionIn,
    add_favourite_detachment: addFavouriteDetachmentIn,
    remove_favourite_detachment: removeFavouriteDetachmentIn,
    add_favourite_datasheet: addFavouriteDatasheetIn,
    remove_favourite_datasheet: removeFavouriteDatasheetIn,
    remember_matchup: rememberMatchupIn,
    forget_matchup: forgetMatchupIn,
    save_ability_reminder: saveAbilityReminderIn,
    delete_ability_reminder: deleteAbilityReminderIn,
    set_push_enabled: setPushEnabledIn,
    set_player_defaults: setPlayerDefaultsIn,
    change_roster_folders: changeRosterFoldersIn,
    sealed_event_command: sealedEventCommandIn,
  } satisfies Record<SyncProductActionName, unknown>
}

export const syncProductInput = z.object({
  id: z.uuid(),
  owner: idInput,
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.number().int().nonnegative(),
  name: z.string(),
  args: z.array(z.unknown()).max(8),
  reportApplied: z.boolean().optional(),
})
export const SYNC_RETENTION_MS = 90 * 24 * 60 * 60 * 1_000

export const syncReceipt = spacetime.procedure({ id: t.string(), owner: t.string(), fingerprint: t.string() }, t.string(), (ctx, input) =>
  operatorTx(ctx, async (tx) => {
    const receipt = await tx.db.syncReceipts.id.find(input.id)
    if (!receipt) return 'null'
    if (receipt.owner !== input.owner || receipt.fingerprint !== input.fingerprint) throw new SenderError('Operation ID reused')
    return productJson({ outcome: receipt.outcome, message: receipt.message })
  }),
)

export const syncProduct = spacetime.procedure({ payload: t.string() }, t.string(), (ctx, { payload }) =>
  operatorTx(ctx, async (tx) => {
    if (payload.length > 2_100_000) throw new SenderError('Saved action is too large')
    const input = decodePayload(syncProductInput, payload, 'Invalid saved action')
    const prior = await tx.db.syncReceipts.id.find(input.id)
    if (prior) {
      if (prior.owner !== input.owner || prior.fingerprint !== input.fingerprint) throw new SenderError('Operation ID reused')
      return input.reportApplied ? productJson({ result: prior.result, applied: false }) : prior.result
    }
    const now = safeNumber(nowMs(tx))
    if (input.createdAt < now - SYNC_RETENTION_MS || input.createdAt > now + 5 * 60_000)
      throw new SenderError('Saved action expired; review it before sending it again')
    const receipts = await tx.db.syncReceipts.owner.filter(input.owner)
    for (const receipt of receipts) if (receipt.createdAt < BigInt(now - SYNC_RETENTION_MS)) await tx.db.syncReceipts.id.delete(receipt.id)
    if (receipts.filter((receipt) => receipt.createdAt >= BigInt(now - SYNC_RETENTION_MS)).length >= 10_000)
      throw new SenderError('Too many recent saved actions')
    const actions = syncProductActions()
    if (!Object.hasOwn(actions, input.name)) throw new SenderError('Unsupported saved action')
    const action = actions[input.name as keyof typeof actions]
    const result = await action(tx, input.args)
    const decoded: unknown = typeof result === 'string' ? JSON.parse(result) : result
    const refusal = productSyncRefusal(input.name, decoded)
    const encoded = productJson(result)
    await tx.db.syncReceipts.insert({
      id: input.id,
      owner: input.owner,
      fingerprint: input.fingerprint,
      createdAt: BigInt(now),
      result: encoded,
      outcome: refusal ? 'refused' : 'applied',
      message: refusal ?? '',
    })
    return input.reportApplied ? productJson({ result: encoded, applied: !refusal }) : encoded
  }),
)
