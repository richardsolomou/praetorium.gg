import { z } from 'zod'
import { commandRefusal } from '../../../core/battle'
import { pointsBudgetOf, withinArmyPoints } from '../../../core/battleFormat'
import { clockLimitMinutes, commandSchema, entryPlanSchema, rosterSnapshotOrNull } from '../../../core/commands'
import { withEntryPlan } from '../../../core/startingPlan'
import { HIDDEN_LIST_GAME_SIDES, hiddenListGameTimeZoneSchema, isGroupOrganizer } from '../../../core/group'
import { GROUP_LEAGUE_PLAYERS_MAX } from '../../../core/groupLeague'
import { LEAGUE_LISTS_MAX, LEAGUE_LISTS_MIN, LIST_VARIETIES } from '../../../core/leagueElimination'
import {
  mayRemindSealedEvent,
  mayRevealSealedEvent,
  readsSealedRoster,
  requiredSealedEventRosterLimit,
  sealedEventAllowanceRefusal,
  sealedEventAllowancesSchema,
  sealedEventArmyPointsError,
  type SealedEventEntryStatus,
  sealedEventReminderRecipients,
  sealedEventSharesPoints,
  sealedEventWarlordValid,
  sealedEventWarlordWaived,
} from '../../../core/sealedEvent'
import type { SyncProductActionName } from '../../../core/syncProductActions'
import type { TableShape } from '../../../core/tableShape'
import { teamDispositionChoices } from '../../../core/teamDisposition'
import { type Context, SenderError, t, procedure, readProcedure } from '../runtime'
import { productSyncRefusal } from '../syncOutcome'
import {
  acceptFriendIn,
  acceptFriendInviteIn,
  activeLoan,
  addFavouriteDatasheetIn,
  addFavouriteDetachmentIn,
  addFavouriteFactionIn,
  addToCollectionIn,
  appendOrganizerCommand,
  battleState,
  cancelFriendInviteIn,
  changeRosterTagsIn,
  clearTeamPicks,
  createBattleIn,
  decodePayload,
  deleteAbilityReminderIn,
  deleteHost,
  eventEntry,
  eventPoints,
  eventTeams,
  fixClock,
  fixClocks,
  forgetMatchupIn,
  fixtureEntries,
  groupMemberRows,
  heldSide,
  hiddenListGameHosts,
  hiddenListGameSeat,
  holdToSide,
  hostOrganizerIds,
  idInput,
  indexGroupBattle,
  insertBattle,
  insertSealedEventEntry,
  isGroupMember,
  LEAGUE_GAME_OPERATIONS,
  leaguePlayerKey,
  leaguePlayers,
  leagueSeed,
  MAX_ID_LENGTH,
  namedHost,
  noticeAboutEvent,
  openFixture,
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
  makeWayForLeague,
  repeatedLeagueList,
  replaceFriendInviteIn,
  requestFriendIn,
  resolveNotices,
  revealSealedEvent,
  safeNumber,
  saveAbilityReminderIn,
  SEAL_NOTICE_KINDS,
  sealedEventAllowances,
  sealedEventArmyPointsInput,
  sealedEventCommandInput,
  sealedEventEntriesFor,
  sealedEventFormatInput,
  sealedEventPointsBudget,
  sealedEventPointsBudgetInput,
  sealedEventRosterLimitInput,
  sealedEventRosterSharingState,
  sealedEventRuleInput,
  sealedEventScheduleInput,
  sealedEventTimeInput,
  sealedListsFit,
  setCollectionCountsAsIn,
  setCollectionModelsIn,
  setCollectionProgressIn,
  setCollectionWantedIn,
  moveCollectionWishesIn,
  setPlayerDefaultsIn,
  setPushEnabledIn,
  setTeamPick,
  setTeamWarlord,
  startingPlanStanding,
  teamSeatRefusal,
  textArg,
  touchEvent,
  touchEventById,
  touchProduct,
  UNSEALED,
  updateOnboardingIn,
  updateOwnedRoster,
  type EventHost,
  type SealedEventEntryRow,
  type SealedEventRow,
} from '.'

/** `ownerId` names whoever acts: an organizer, or for sealing, revealing and battles, an entrant. */
type SealedEventCommand = {
  tx: Context
  value: unknown
  host: EventHost
  event: SealedEventRow
  ownerId: string
  organizer: boolean
  leagueId: string | undefined
}

async function createHiddenListGame(tx: Context, value: unknown) {
  const input = sealedEventCommandInput(
    z.object({
      eventId: idInput,
      eventToken: idInput,
      ownerId: idInput,
      groupToken: idInput,
      format: sealedEventFormatInput,
      rosterLimit: sealedEventRosterLimitInput,
      allowances: sealedEventAllowancesSchema.default([]),
      pointsBudget: sealedEventPointsBudgetInput.default(null),
      soloPoints: sealedEventArmyPointsInput.default(null),
      allyPoints: sealedEventArmyPointsInput.default(null),
      sharedPoints: z.boolean().default(false),
      schedule: sealedEventScheduleInput.default({ playsAt: null, sealBy: null }),
      clockLimitMinutes: clockLimitMinutes.nullable().default(null),
      timeZone: hiddenListGameTimeZoneSchema.default('UTC'),
      // Starts the group's league with these lists to seal, in place of a game of its own.
      league: z
        .object({
          id: idInput,
          seed: leagueSeed,
          /** Makes it a list elimination league, with an event for each list after the first. */
          elimination: z
            .object({
              variety: z.enum(LIST_VARIETIES),
              moreEvents: z
                .array(z.object({ id: idInput, token: idInput }))
                .min(LEAGUE_LISTS_MIN - 1)
                .max(LEAGUE_LISTS_MAX - 1),
            })
            .optional(),
        })
        .optional(),
      now: sealedEventTimeInput,
    }),
    value,
  )
  const { league } = input
  const points = sealedEventPointsBudget(input.format, input.rosterLimit, input.pointsBudget)
  if (!points || sealedEventArmyPointsError(input.format, input)) return 'forbidden'
  const group = await tx.db.groups.token.find(input.groupToken)
  if (!group || !isGroupOrganizer(group, await groupMemberRows(tx, group), input.ownerId)) return 'forbidden'
  const createdAt = BigInt(input.now)
  // A list elimination league seals each of a player's lists in an event of its own, all on the same terms.
  const moreEvents = league?.elimination?.moreEvents ?? []
  if (league) {
    // A league plays its fixtures one on one, a group runs one league at a time, and the league sets its own chess clock and
    // dates.
    if (
      input.format !== '1v1' ||
      input.clockLimitMinutes !== null ||
      input.schedule.playsAt !== null ||
      input.schedule.sealBy !== null ||
      !(await makeWayForLeague(tx, await tx.db.groupLeagues.groupId.find(group.id)))
    )
      return 'forbidden'
    await tx.db.groupLeagues.insert({
      id: league.id,
      groupId: group.id,
      seed: league.seed,
      createdAt,
      listsEach: league.elimination && moreEvents.length + 1,
      listVariety: league.elimination?.variety,
    })
  } else
    for (const { game } of await hiddenListGameHosts(tx, group))
      if (game.supersededAt === undefined) await tx.db.hiddenListGames.eventId.update({ ...game, supersededAt: createdAt })
  for (const [index, { id, token }] of [{ id: input.eventId, token: input.eventToken }, ...moreEvents].entries()) {
    await tx.db.hiddenListGames.insert({
      eventId: id,
      groupId: group.id,
      creatorId: input.ownerId,
      createdAt,
      timeZone: input.timeZone,
      leagueId: league?.id,
      leagueSlot: moreEvents.length ? index + 1 : undefined,
    })
    await tx.db.sealedEvents.insert({
      id,
      token,
      format: input.format,
      rosterLimit: input.rosterLimit,
      allowances: JSON.stringify(input.allowances),
      pointsBudget: points.budget,
      playsAt: input.schedule.playsAt === null ? undefined : BigInt(input.schedule.playsAt),
      sealBy: input.schedule.sealBy === null ? undefined : BigInt(input.schedule.sealBy),
      createdAt,
      soloPoints: input.soloPoints ?? undefined,
      allyPoints: input.allyPoints ?? undefined,
      clockLimitMinutes: input.clockLimitMinutes ?? undefined,
      sharedPoints: input.sharedPoints || undefined,
    })
  }
  await touchEventById(tx, input.eventId)
  return null
}

async function updateEvent({ tx, value, host, event, ownerId, leagueId }: SealedEventCommand) {
  const input = sealedEventCommandInput(
    z.object({
      rule: sealedEventRuleInput.nullable().default(null),
      // Absent from an older client, which leaves the date and the roster deadline as they stand.
      schedule: sealedEventScheduleInput.optional(),
      // Absent from an older client, which leaves the chess clock as it stands.
      clockLimitMinutes: clockLimitMinutes.nullable().optional(),
    }),
    value,
  )
  // A list elimination league's lists are sealed in several events on the same terms, so none changes alone.
  if (host.game.leagueSlot !== undefined) return 'forbidden'
  if (
    leagueId !== undefined &&
    ((input.rule !== null && input.rule.format !== '1v1') ||
      (input.schedule && (input.schedule.playsAt !== null || input.schedule.sealBy !== null)) ||
      (input.clockLimitMinutes !== undefined && input.clockLimitMinutes !== null))
  )
    return 'forbidden'
  const entries = await sealedEventEntriesFor(tx, event.id)
  const shapeChanged = input.rule !== null && (input.rule.format !== event.format || input.rule.rosterLimit !== event.rosterLimit)
  const pointsChanged =
    input.rule !== null &&
    ((input.rule.soloPoints !== undefined && input.rule.soloPoints !== (event.soloPoints ?? null)) ||
      (input.rule.allyPoints !== undefined && input.rule.allyPoints !== (event.allyPoints ?? null)) ||
      (input.rule.sharedPoints !== undefined && input.rule.sharedPoints !== (event.sharedPoints ?? false)))
  const rule =
    input.rule &&
    (shapeChanged ||
      pointsChanged ||
      (input.rule.pointsBudget !== undefined &&
        sealedEventPointsBudget(input.rule.format, input.rule.rosterLimit, input.rule.pointsBudget)?.budget !== event.pointsBudget) ||
      (input.rule.allowances !== undefined && JSON.stringify(input.rule.allowances) !== JSON.stringify(sealedEventAllowances(event))))
      ? input.rule
      : null
  // Points per army and allowances stay open after sealing, as long as every sealed list still meets them; the format,
  // size and a duel's own total lock, since changing them unseats or reprices every list.
  const openAfterSealing =
    rule !== null && !shapeChanged && (rule.pointsBudget === undefined || (rule.pointsBudget ?? undefined) === event.pointsBudget)
  if (rule) {
    if (event.revealedAt !== undefined) return 'closed'
    if (!openAfterSealing && entries.some((entry) => entry.rosterSnapshot !== undefined)) return 'sealed'
  }
  const refusal = rule && (await saveEventRule(tx, event, entries, rule))
  if (refusal) return refusal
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
  await touchEvent(tx, host)
  return { ruleChanged: rule !== null }
}

async function saveEventRule(
  tx: Context,
  event: SealedEventRow,
  entries: readonly SealedEventEntryRow[],
  rule: z.infer<typeof sealedEventRuleInput>,
) {
  const points =
    rule.pointsBudget === undefined
      ? { budget: rule.format === '1v1' && rule.rosterLimit === event.rosterLimit ? event.pointsBudget : undefined }
      : sealedEventPointsBudget(rule.format, rule.rosterLimit, rule.pointsBudget)
  // Points per army belong to the format and size they were set for, so changing either drops ones left unsaid.
  const kept = rule.format === event.format && rule.rosterLimit === event.rosterLimit
  const soloPoints = rule.soloPoints === undefined ? (kept ? event.soloPoints : undefined) : (rule.soloPoints ?? undefined)
  const allyPoints = rule.allyPoints === undefined ? (kept ? event.allyPoints : undefined) : (rule.allyPoints ?? undefined)
  const sharedPoints = rule.sharedPoints === undefined ? (kept ? event.sharedPoints : undefined) : rule.sharedPoints || undefined
  if (!points || sealedEventArmyPointsError(rule.format, { soloPoints, allyPoints, sharedPoints })) return 'forbidden'
  const next = {
    ...event,
    format: rule.format,
    rosterLimit: rule.rosterLimit,
    allowances: rule.allowances === undefined ? event.allowances : JSON.stringify(rule.allowances),
    pointsBudget: points.budget,
    soloPoints,
    allyPoints,
    sharedPoints,
  }
  if (!sealedListsFit(next, entries)) return 'misfit'
  await tx.db.sealedEvents.id.update(next)
  // Sizes and pairs follow the format and points; what lists may waive leaves them standing.
  if (!kept) {
    for (const entry of entries) await tx.db.sealedEventEntries.key.update({ ...entry, requiredLimit: undefined, teamId: undefined })
    // The sides players were held to are gone with the format, and no list is sealed for a hold to protect.
    await tx.db.sealedEvents.id.update({ ...next, sideLocks: undefined })
    await clearTeamPicks(tx, event.id)
  }
  return null
}

async function deleteEvent({ tx, host }: SealedEventCommand) {
  await deleteHost(tx, host)
  return 'deleted'
}

async function setBattlefield({ tx, value, host, event, ownerId }: SealedEventCommand) {
  const input = sealedEventCommandInput(
    z.object({
      round: z.number().int().min(0),
      table: z.number().int().min(0),
      battlefield: z.object({ patternId: idInput, terrainLayoutId: idInput }).nullable(),
    }),
    value,
  )
  if (event.revealedAt === undefined) return 'not-ready'
  // A hidden-list game has one table; its battlefield is every battle's.
  if (input.round !== 0 || input.table !== 0) return 'stale'
  const battleIds = (await tx.db.eventBattles.eventId.filter(event.id)).map(({ battleId }) => battleId)
  const command = input.battlefield && { kind: 'fix-battlefield' as const, ...input.battlefield }
  const battles: ({ battleId: string } & Awaited<ReturnType<typeof battleState>>)[] = []
  for (const battleId of battleIds) battles.push({ battleId, ...(await battleState(tx, battleId)) })
  // Clearing has no command to send a battle, so a table already sat down at keeps a battlefield.
  if (battles.some(({ state }) => state.status !== 'setup' || !command)) return 'started'
  if (command) for (const battle of battles) await appendOrganizerCommand(tx, battle, ownerId, command)
  const key = battlefieldKey(event.id)
  if (command) await tx.db.eventBattlefields.key.upsert({ key, eventId: event.id, round: 0, table: 0, ...input.battlefield! })
  else await tx.db.eventBattlefields.key.delete(key)
  await touchEvent(tx, host)
  return 'set'
}

async function shareRoster({ tx, value, event, ownerId }: SealedEventCommand) {
  const current = await sealedEventRosterSharingState(tx, event, ownerId)
  if (!current) return 'unavailable'
  const input = sealedEventCommandInput(
    z.object({ submittedAt: sealedEventTimeInput, now: sealedEventTimeInput, rosterId: idInput }),
    value,
  )
  if (current.state.submittedAt !== input.submittedAt || current.roster.id !== input.rosterId) return 'stale'
  if (current.roster.visibility !== 'public')
    await updateOwnedRoster(tx, current.roster.id, ownerId, BigInt(input.now), { visibility: 'public' })
  return changedRosterSharing(tx, event, ownerId)
}

async function dismissRosterSharing({ tx, event, ownerId }: SealedEventCommand) {
  const current = await sealedEventRosterSharingState(tx, event, ownerId)
  if (!current) return 'unavailable'
  if (!current.roster.sharingDeclined) await tx.db.rosters.id.update({ ...current.roster, sharingDeclined: true })
  return changedRosterSharing(tx, event, ownerId)
}

async function changedRosterSharing(tx: Context, event: SealedEventRow, ownerId: string) {
  await touchProduct(tx, ownerId, 'sealed-events', 'rosters')
  return (await sealedEventRosterSharingState(tx, event, ownerId))!.state
}

async function setSide({ tx, value, host, event, ownerId }: SealedEventCommand) {
  const input = sealedEventCommandInput(z.object({ side: z.enum(HIDDEN_LIST_GAME_SIDES).nullable(), now: sealedEventTimeInput }), value)
  if (event.revealedAt !== undefined || (event.sealBy !== undefined && BigInt(input.now) > event.sealBy)) return 'closed'
  if (!(await isGroupMember(tx, host.group.id, ownerId))) return 'members-only'
  const entry = await eventEntry(tx, event.id, ownerId)
  if (input.side === null) {
    if (!entry) return 'updated'
    await holdToSide(tx, event, entry)
    if (entry.teamId) await clearTeamPicks(tx, event.id, new Set([entry.teamId]))
    await tx.db.sealedEventEntries.key.delete(entry.key)
    await touchEvent(tx, host)
    return 'updated'
  }
  const seat = hiddenListGameSeat(event.format, event.rosterLimit, input.side)
  if (!seat) return 'wrong-format'
  if (entry && entry.teamId === seat.teamId && entry.requiredLimit === seat.requiredLimit) return 'updated'
  const held = await heldSide(tx, event, ownerId, entry ?? undefined)
  if (held !== undefined && held !== seat.teamId) return 'side-locked'
  const taken = (await sealedEventEntriesFor(tx, event.id)).filter(
    (row) => row.userId !== ownerId && row.status === 'accepted' && row.teamId === seat.teamId && row.requiredLimit === seat.requiredLimit,
  ).length
  if (taken >= seat.places) return 'full'
  // Both sides' Force Disposition and Warlord picks were made for the old line-up, so each side chooses again.
  await clearTeamPicks(tx, event.id, new Set([entry?.teamId, seat.teamId].filter((id): id is string => id !== undefined)))
  if (!entry) await insertSealedEventEntry(tx, event.id, ownerId, input.now)
  const current = (await eventEntry(tx, event.id, ownerId))!
  await tx.db.sealedEventEntries.key.update({
    ...current,
    status: 'accepted',
    teamId: seat.teamId,
    requiredLimit: seat.requiredLimit,
    // A list sealed for another seat may not fit this one, so it is sealed again.
    ...UNSEALED,
  })
  await touchEvent(tx, host)
  return 'updated'
}

async function submitRoster({ tx, value, host, event, leagueId }: SealedEventCommand) {
  const input = sealedEventCommandInput(
    z.object({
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
    event.revealedAt === undefined &&
    !(await eventEntry(tx, event.id, input.userId)) &&
    (await isGroupMember(tx, host.group.id, input.userId))
  )
    await insertSealedEventEntry(tx, event.id, input.userId, input.now)
  const entry = await eventEntry(tx, event.id, input.userId)
  // After the reveal only a list an organizer unsealed is replaced; one never sealed would answer every list it shows.
  if (
    !entry ||
    entry.status !== 'accepted' ||
    (event.revealedAt !== undefined && (entry.rosterSnapshot !== undefined || entry.unsealedAt === undefined))
  )
    return { outcome: 'missing' }
  // The deadline closes sealing until the reveal.
  if (event.revealedAt === undefined && event.sealBy !== undefined && BigInt(input.now) > event.sealBy) return { outcome: 'past-deadline' }
  const requiredLimit = requiredSealedEventRosterLimit(
    (event.format ?? null) as TableShape | null,
    event.rosterLimit ?? null,
    entry.requiredLimit ?? null,
    entry.teamId ?? null,
  )
  const team = event.format === '2v1' || event.format === '2v2'
  if (team && requiredLimit === null) return { outcome: 'unassigned' }
  if (!team && requiredLimit !== null && input.rosterLimit !== requiredLimit) return { outcome: 'wrong-limit' }
  const submitted = rosterSnapshotOrNull(input.snapshot)
  if (!submitted) return { outcome: 'missing' }
  const allowances = sealedEventAllowances(event)
  if (!sealedEventWarlordWaived(submitted, allowances) && !sealedEventWarlordValid(submitted))
    return { outcome: 'invalid-warlords', format: event.format ?? null }
  const refusal = sealedEventAllowanceRefusal(submitted, allowances)
  if (refusal) return { outcome: 'disallowed', message: refusal }
  if (event.pointsBudget !== undefined && (submitted.built?.pointsBudget ?? submitted.built?.limit) !== event.pointsBudget)
    return { outcome: 'wrong-budget', pointsBudget: event.pointsBudget }
  if (!team && submitted.built && !withinArmyPoints(submitted.built, pointsBudgetOf(submitted.built)))
    return { outcome: 'over-points', points: pointsBudgetOf(submitted.built) }
  const teammate =
    entry.teamId === undefined
      ? undefined
      : (await sealedEventEntriesFor(tx, event.id)).find(
          (row) => row.userId !== input.userId && row.teamId === entry.teamId && row.status === 'accepted',
        )
  if (team) {
    if (!submitted.built) return { outcome: 'wrong-limit' }
    const partner = rosterSnapshotOrNull(teammate?.rosterSnapshot)?.built ?? null
    const seat = teamSeatRefusal(event, entry, submitted.built, partner)
    if (seat.refusal === 'wrong-limit') return { outcome: 'wrong-limit' }
    if (seat.refusal === 'over-points') return { outcome: 'over-points', points: seat.points }
    // Allies bring lists saved to the same points total, so the first to seal sets it for the other, unless they share points.
    if (
      partner &&
      !sealedEventSharesPoints(eventPoints(event), { requiredLimit: entry.requiredLimit ?? null }) &&
      pointsBudgetOf(partner) !== pointsBudgetOf(submitted.built)
    )
      return { outcome: 'ally-mismatch', pointsBudget: pointsBudgetOf(partner) }
  }
  if (event.format === '2v2' && !teammate) return { outcome: 'unassigned' }
  // After reveal the pair's card is fixed, so a replacement list must leave it one the pair still offers.
  const pick =
    event.revealedAt !== undefined && entry.teamId
      ? await tx.db.sealedEventTeams.key.find(JSON.stringify([event.id, entry.teamId]))
      : undefined
  if (pick) {
    const partner = rosterSnapshotOrNull(teammate?.rosterSnapshot)
    if (partner && !teamDispositionChoices([submitted, partner]).includes(pick.disposition))
      return { outcome: 'disposition-dropped', disposition: pick.disposition }
  }
  const saved = await tx.db.rosters.id.find(input.rosterId)
  if (
    !saved ||
    (saved.userId !== input.userId && !(await activeLoan(tx, saved.id, input.userId))) ||
    saved.updatedAt !== BigInt(input.rosterUpdatedAt) ||
    (requiredLimit !== null && saved.limit !== (team ? submitted.built?.limit : requiredLimit))
  )
    return { outcome: 'missing' }
  const repeats = leagueId === undefined ? null : await repeatedLeagueList(tx, leagueId, event.id, input.userId, submitted)
  if (repeats) return { outcome: 'repeats', ...repeats }
  // Sealing a list for a league's draft is how a member joins it.
  if (leagueId !== undefined && event.revealedAt === undefined) {
    const key = leaguePlayerKey(leagueId, input.userId)
    if (!(await tx.db.groupLeaguePlayers.key.find(key))) {
      if ((await leaguePlayers(tx, leagueId)).length >= GROUP_LEAGUE_PLAYERS_MAX) return { outcome: 'full' }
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
  return { outcome: 'sealed', format: event.format ?? null, requiredLimit }
}

async function chooseDisposition(command: SealedEventCommand) {
  const { disposition } = sealedEventCommandInput(
    z.object({ disposition: z.string().min(1).max(64), now: sealedEventTimeInput }),
    command.value,
  )
  return chooseForTeam(command, disposition, 'choices', setTeamPick)
}

async function chooseWarlord(command: SealedEventCommand) {
  const { userId } = sealedEventCommandInput(z.object({ userId: idInput, now: sealedEventTimeInput }), command.value)
  return chooseForTeam(command, userId, 'warlordChoices', setTeamWarlord)
}

async function chooseForTeam(
  { tx, host, event, ownerId }: SealedEventCommand,
  choice: string,
  offered: 'choices' | 'warlordChoices',
  save: typeof setTeamPick,
) {
  if (event.revealedAt !== undefined) return { outcome: 'closed' }
  const entry = await eventEntry(tx, event.id, ownerId)
  if (!entry || entry.status !== 'accepted' || !entry.teamId) return { outcome: 'missing' }
  const team = (await eventTeams(tx, event.id, await sealedEventEntriesFor(tx, event.id))).find(
    (candidate) => candidate.id === entry.teamId,
  )
  if (!team || !team[offered].includes(choice)) return { outcome: 'not-offered' }
  await save(tx, event.id, team.id, choice)
  await touchEvent(tx, host)
  return { outcome: 'chosen' }
}

/** Told to its player and the allies who may read the plan alone, since nobody else may know it changed. */
async function setStartingPlan({ tx, value, host, event, ownerId }: SealedEventCommand) {
  const { plan } = sealedEventCommandInput(z.object({ plan: entryPlanSchema }), value)
  const entry = await eventEntry(tx, event.id, ownerId)
  if (!entry || !(await startingPlanStanding(tx, host, entry))) return 'closed'
  const units = new Set(rosterSnapshotOrNull(entry.rosterSnapshot)?.built?.units.map((unit) => unit.key))
  const named = Object.entries(plan).flatMap(([key, start]) => [key, ...(start.formation === 'embarked' ? [start.transportKey] : [])])
  if (named.some((key) => !units.has(key))) return 'unknown-unit'
  await tx.db.sealedEventEntries.key.update({ ...entry, startingPlan: JSON.stringify(plan) })
  const format = (event.format ?? null) as TableShape | null
  const seated = (row: SealedEventEntryRow) => ({
    userId: row.userId,
    status: row.status as SealedEventEntryStatus,
    teamId: row.teamId ?? null,
  })
  for (const row of await sealedEventEntriesFor(tx, event.id))
    if (readsSealedRoster(format, seated(row), seated(entry))) await touchProduct(tx, row.userId, 'sealed-events')
  return 'saved'
}

async function revealEvent({ tx, value, host, event, ownerId, organizer }: SealedEventCommand) {
  const input = sealedEventCommandInput(z.object({ now: sealedEventTimeInput }), value)
  if (event.revealedAt !== undefined) return { outcome: 'not-ready' }
  const actor = await eventEntry(tx, event.id, ownerId)
  if (!mayRevealSealedEvent(organizer, actor ? { status: actor.status as SealedEventEntryStatus } : null)) return { outcome: 'forbidden' }
  const revealed = await revealSealedEvent(tx, event, input.now, ownerId)
  if (revealed.outcome === 'revealed') await touchEvent(tx, host)
  return revealed
}

async function unsealRoster({ tx, value, host, event }: SealedEventCommand) {
  const input = sealedEventCommandInput(z.object({ userId: idInput }), value)
  if (event.revealedAt === undefined) return 'not-revealed'
  const entry = await eventEntry(tx, event.id, input.userId)
  if (!entry || entry.status !== 'accepted' || entry.rosterSnapshot === undefined) return 'missing'
  // A list that is out, or whose player is, has nothing left to be corrected for, and unsealing would empty the league's record of it.
  if (host.game.leagueSlot !== undefined && !(await startingPlanStanding(tx, host, entry))) return 'missing'
  await tx.db.sealedEventEntries.key.update({ ...entry, ...UNSEALED, unsealedAt: tx.now })
  // The layouts on offer depend on the armies, so a changed army chooses again.
  await tx.db.eventBattlefields.key.delete(battlefieldKey(event.id))
  await touchEvent(tx, host)
  return 'unsealed'
}

async function remindEntrants({ tx, value, host, event, ownerId }: SealedEventCommand) {
  const input = sealedEventCommandInput(z.object({ now: sealedEventTimeInput }), value)
  const remindedAt = event.remindedAt === undefined ? null : safeNumber(event.remindedAt)
  if (!mayRemindSealedEvent(remindedAt, input.now)) return { outcome: 'too-soon', remindedAt }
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
  if (!recipientIds.length) return { outcome: 'nobody' }
  await tx.db.sealedEvents.id.update({ ...event, remindedAt: BigInt(input.now) })
  await touchEvent(tx, host)
  return { outcome: 'reminded', recipientIds }
}

async function createEventBattle({ tx, value, host, event, ownerId, leagueId }: SealedEventCommand) {
  const input = sealedEventCommandInput(
    z.object({
      id: idInput,
      battleToken: idInput,
      userId: idInput,
      allyIds: z.array(idInput).max(3),
      opponentIds: z.array(idInput).min(1).max(3),
      initialCommands: z.array(commandSchema).max(1_000),
      now: sealedEventTimeInput,
      expectedEntries: z.array(z.object({ userId: idInput, snapshot: z.string().max(1_000_000) })).max(128),
      fixtureKey: z
        .string()
        .max(MAX_ID_LENGTH * 2)
        .optional(),
    }),
    value,
  )
  if (event.revealedAt === undefined) return false
  // A revealed game still lists a player who has since left the group, who no longer starts its battles.
  if (!(await isGroupMember(tx, host.group.id, ownerId))) return false
  // A league's sealed lists play only its fixtures, and each counts for its group as any fixture does.
  const counts = leagueId !== undefined ? { kind: 'set-battle-group' as const, groupId: host.group.id } : null
  const initialCommands = counts ? [counts, ...input.initialCommands] : input.initialCommands
  const opened =
    leagueId === undefined
      ? undefined
      : input.fixtureKey === undefined
        ? null
        : await openFixture(tx, input.fixtureKey, { ...input, guestNames: [], initialCommands })
  if (opened === null || (opened && opened.league.id !== leagueId)) return false
  const seatIds = [input.userId, ...input.allyIds, ...input.opponentIds]
  if (seatIds.length > 4 || new Set(seatIds).size !== seatIds.length) return false
  // Each player brings the list they chose, which may be sealed in another of the league's events.
  const chosen = opened?.league.listsEach === undefined ? undefined : await fixtureEntries(tx, opened.fixture)
  if (chosen === null) return false
  const entries = (chosen ?? (await sealedEventEntriesFor(tx, event.id))).filter(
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
    return false
  if (seatIds.some((id) => !entries.some((entry) => entry.userId === id))) return false
  // Each list is taken with its entry's plan as it stands now, which stays this battle's whatever the player changes next.
  const plans = new Map(entries.map((entry) => [entry.userId, entry.startingPlan]))
  const planned = initialCommands.map((command) => {
    if (command.kind !== 'attach-roster') return command
    const plan = plans.get(command.playerId!)
    return { ...command, roster: withEntryPlan(command.roster, plan ? entryPlanSchema.parse(JSON.parse(plan)) : null) }
  })
  const seats = [
    { id: input.userId, side: 0 },
    ...input.allyIds.map((id) => ({ id, side: 0 })),
    ...input.opponentIds.map((id) => ({ id, side: 1 })),
  ]
  await insertBattle(tx, { id: input.id, token: input.battleToken, now: input.now, by: input.userId, seats }, planned, (state, command) => {
    if (command.kind === 'set-battle-group' && command !== counts) return 'a group is chosen during setup'
    const refusal = commandRefusal(state, input.userId, command, command.kind === 'fix-battlefield' || command.kind === 'fix-clock')
    // Sealing strips a list's saved ID, so one with no units reads as faction-only, but the server built these lists from
    // accepted entries, so that refusal never applies.
    if (command.kind === 'attach-roster' && refusal?.code === 'faction-only-army') return null
    return refusal?.message ?? null
  })
  // A fixture's battle belongs to its league, which frees the fixture again if the battle is deleted.
  await tx.db.eventBattles.insert({ battleId: input.id, eventId: opened?.league.id ?? event.id })
  // The server built the battle's clock from an earlier read, so the event's limit now is the one that holds.
  await fixClock(tx, input.id, (opened ? opened.league.clockLimitMinutes : event.clockLimitMinutes) ?? null, input.userId)
  if (opened) {
    await tx.db.roundPairings.key.update({ ...opened.fixture, battleId: input.id })
    await indexGroupBattle(tx, input.id)
  }
  await touchEvent(tx, host)
  return true
}

const battlefieldKey = (eventId: string) => JSON.stringify([eventId, 0, 0])

const SEALED_EVENT_OPERATIONS: Record<string, (command: SealedEventCommand) => Promise<unknown>> = {
  update: updateEvent,
  delete: deleteEvent,
  'set-battlefield': setBattlefield,
  'share-roster': shareRoster,
  'dismiss-roster-sharing': dismissRosterSharing,
  'set-side': setSide,
  submit: submitRoster,
  'set-team-disposition': chooseDisposition,
  'set-team-warlord': chooseWarlord,
  reveal: revealEvent,
  unseal: unsealRoster,
  remind: remindEntrants,
  'create-battle': createEventBattle,
  'set-starting-plan': setStartingPlan,
}

/** Operations an entrant may ask for, each checking for itself what they may do; every other takes an organizer. */
const ENTRANT_OPERATIONS = new Set([
  'submit',
  'set-side',
  'set-team-disposition',
  'set-team-warlord',
  'create-battle',
  'set-starting-plan',
  'reveal',
  'share-roster',
  'dismiss-roster-sharing',
])

const PAST_GAME_OPERATIONS = new Set(['delete', 'share-roster', 'dismiss-roster-sharing'])

export async function sealedEventCommandIn(tx: Context, args: unknown[]) {
  const [payload] = z.tuple([textArg]).parse(args)
  const value = decodePayload(z.unknown(), payload, 'Invalid sealed event command')
  const operation = sealedEventCommandInput(z.object({ op: z.string() }), value).op
  if (operation === 'create-hidden-list-game') return createHiddenListGame(tx, value)
  // An action saved offline by an older client may name an operation this server lacks, and refusing it lets its queue move on.
  if (!Object.hasOwn(SEALED_EVENT_OPERATIONS, operation)) return 'forbidden'
  const base = sealedEventCommandInput(z.object({ token: idInput, eventToken: z.string().max(MAX_ID_LENGTH).default('') }), value)
  const host = await namedHost(tx, base.token, base.eventToken)
  if (!host) return operation === 'reveal' ? { outcome: 'not-ready' } : 'missing'
  const { ownerId } = sealedEventCommandInput(z.object({ ownerId: idInput }), value)
  const organizer = (await hostOrganizerIds(tx, host)).includes(ownerId)
  if (!organizer && !ENTRANT_OPERATIONS.has(operation)) return 'forbidden'
  if ((await pastHiddenListGame(tx, host)) && !PAST_GAME_OPERATIONS.has(operation)) return 'past'
  const { leagueId } = host.game
  if (leagueId !== undefined && !LEAGUE_GAME_OPERATIONS.has(operation)) return 'forbidden'
  return SEALED_EVENT_OPERATIONS[operation]!({ tx, value, host, event: host.event, ownerId, organizer, leagueId })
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
    move_collection_wishes: moveCollectionWishesIn,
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
    change_roster_tags: changeRosterTagsIn,
    sealed_event_command: sealedEventCommandIn,
  } satisfies Record<SyncProductActionName, unknown>
}

const syncProductInput = z.object({
  id: z.uuid(),
  owner: idInput,
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: z.number().int().nonnegative(),
  name: z.string(),
  args: z.array(z.unknown()).max(8),
  reportApplied: z.boolean().optional(),
})
const SYNC_RETENTION_MS = 90 * 24 * 60 * 60 * 1_000

export const syncReceipt = readProcedure({ id: t.string(), owner: t.string(), fingerprint: t.string() }, async (tx, input) => {
  const receipt = await tx.db.syncReceipts.id.find(input.id)
  if (!receipt) return null
  if (receipt.owner !== input.owner || receipt.fingerprint !== input.fingerprint) throw new SenderError('Operation ID reused')
  return { outcome: receipt.outcome, message: receipt.message }
})

export const syncProduct = procedure({ payload: t.string() }, async (tx, { payload }) => {
  if (payload.length > 2_100_000) throw new SenderError('Saved action is too large')
  const input = decodePayload(syncProductInput, payload, 'Invalid saved action')
  const prior = await tx.db.syncReceipts.id.find(input.id)
  if (prior) {
    if (prior.owner !== input.owner || prior.fingerprint !== input.fingerprint) throw new SenderError('Operation ID reused')
    const result: unknown = JSON.parse(prior.result)
    return input.reportApplied ? { result, applied: false } : result
  }
  const now = safeNumber(tx.now)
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
  const refusal = productSyncRefusal(input.name, result)
  await tx.db.syncReceipts.insert({
    id: input.id,
    owner: input.owner,
    fingerprint: input.fingerprint,
    createdAt: BigInt(now),
    result: productJson(result),
    outcome: refusal ? 'refused' : 'applied',
    message: refusal ?? '',
  })
  return input.reportApplied ? { result, applied: !refusal } : result
})
