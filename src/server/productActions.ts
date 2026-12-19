import type { z } from 'zod'
import { rosterTagNames } from '../core/rosterTags'
import { publishGroupLeagueSchema, rosterContentSchema, type saveRosterSchema } from '../contracts/schemas'
import { currentRosterIds } from '../core/retiredCatalogueIds'
import { offlineActionSchemas as schemas, type OfflineActionKind } from '../contracts/offlineActions'
import { onboardingAnswer } from '../contracts/onboarding'
import { app } from './app'
import { previewFactionIds } from './preferenceIds'
import { rosterForUse, fieldedSealedList } from './rosterUsage'
import { captureMutation, captureBattleCreated, captureSealedEventCreated, captureSealedEventBattleCreated } from './mutationTelemetry'
import { requireUserId } from './playerSession'
import { mutationRpc } from './rpc'
import { rosterVariantProperties } from './rosterTelemetry'

/** What an app from before tags hears when it changes a folder. */
// Worded for both who meet it: a player on an app from before tags, and one whose updated app syncs a folder change the
// older one queued.
const FOLDERS_ARE_TAGS =
  'Folders are now tags, so this folder change was not saved. Tag your rosters in the library instead, after you update Praetorium if it still shows folders.'

function action<S extends z.ZodType, R>(schema: S, work: (owner: string, data: z.output<S>) => Promise<R>) {
  return (owner: string, input: unknown) => work(owner, schema.parse(input))
}

/** Runs a product action from a server function as the signed-in player. */
export function signedInAction<R>(run: (owner: string, input: unknown) => Promise<R>, input: unknown) {
  return mutationRpc(async () => run(await requireUserId(), input))
}

/** The faction IDs served beside the default rules, so a favourite or pairing on one rules version leaves another's alone. */
const previewFactions = async () => previewFactionIds((await app().factionsFor())?.factions ?? [])

/** A roster as a seal compares it: alerts belong to the player, so a device's older copy of them never conflicts. */
const sealedContent = (roster: z.infer<typeof saveRosterSchema>) =>
  JSON.stringify({ ...roster, prep: roster.prep && { ...roster.prep, reminders: undefined } })

const submitRosterSchema = schemas.submitSealedEventRoster.partial({ capturedRoster: true, catalogueRevision: true })

export async function submitSealedEventRoster(owner: string, data: z.output<typeof submitRosterSchema>) {
  const { saved, snapshot } = await rosterForUse(owner, data.rosterId, { lent: true, sealing: true })
  if (
    data.capturedRoster !== undefined &&
    (![data.capturedRoster, currentRosterIds(data.capturedRoster)].some(
      // A capture is either the device's resolved copy, or older input the server's copy has since been resolved from.
      (captured) => sealedContent(captured) === sealedContent(rosterContentSchema.parse(saved)),
    ) ||
      (await app().catalogueFor(saved.catalogueId))?.index.revision !== data.catalogueRevision)
  )
    throw new Response('This roster or its army data changed after you chose to seal it. Review the saved action before sealing again.', {
      status: 409,
    })
  const result = await app().service.sealedEventService.submitSealedEventRoster(
    data.token,
    owner,
    saved,
    snapshot,
    data.eventToken,
    data.disposition,
  )
  captureMutation(owner, 'sealed_event_roster_submitted', {
    format: result.format,
    required_limit: result.requiredLimit,
    ...(await rosterVariantProperties(saved.id, { owner })),
  })
  return null
}

export const publishGroupLeague = action(publishGroupLeagueSchema, async (owner, { token, ...draw }) => {
  await app().service.groupService.publishLeague(token, owner, draw)
  captureMutation(owner, 'group_league_published', { players: draw.playerIds.length })
})

export const productActions = {
  setOwned: action(schemas.setOwned, async (owner, data) => {
    const result = await app().service.rosterService.setOwned(owner, data.entryId, data.owned)
    captureMutation(owner, 'player_collection_updated', { owned: data.owned })
    return result
  }),
  setCollectionModels: action(schemas.setCollectionModels, async (owner, data) => {
    await app().service.rosterService.setCollectionModels(owner, data.entryId, data.models)
    captureMutation(owner, 'player_collection_counted', { models: data.models })
  }),
  setCollectionProgress: action(schemas.setCollectionProgress, async (owner, data) => {
    await app().service.rosterService.setCollectionProgress(owner, data.entryId, { built: data.built, painted: data.painted })
    captureMutation(owner, 'player_collection_progressed', { built: data.built, painted: data.painted })
  }),
  setCollectionCountsAs: action(schemas.setCollectionCountsAs, async (owner, data) => {
    await app().service.rosterService.setCollectionCountsAs(owner, data.entryId, data.countsAs)
    captureMutation(owner, 'player_collection_linked', { datasheets: data.countsAs.length })
  }),
  setCollectionWanted: action(schemas.setCollectionWanted, async (owner, data) => {
    await app().service.rosterService.setCollectionWanted(owner, data.entryId, data.wanted)
    captureMutation(owner, 'player_collection_wished', { wanted: data.wanted })
  }),
  moveCollectionWishes: action(schemas.moveCollectionWishes, async (owner, data) => {
    await app().service.rosterService.moveCollectionWishes(owner, data.entryId, data.models)
    captureMutation(owner, 'player_collection_wish_moved', { models: data.models })
  }),
  setFavouriteFaction: action(schemas.setFavouriteFaction, async (owner, data) => {
    await app().service.rosterService.setFavouriteFaction(owner, data.catalogueId, data.favourite, await previewFactions())
    captureMutation(owner, 'favourite_faction_updated', { favourite: data.favourite })
    return null
  }),
  setFavouriteDetachment: action(schemas.setFavouriteDetachment, async (owner, data) => {
    const previews = await previewFactions()
    await app().service.rosterService.setFavouriteDetachment(owner, data.catalogueId, data.detachmentId, data.favourite, previews)
    captureMutation(owner, 'favourite_detachment_updated', { favourite: data.favourite })
    return null
  }),
  setFavouriteDatasheet: action(schemas.setFavouriteDatasheet, async (owner, data) => {
    await app().service.rosterService.setFavouriteDatasheet(owner, data.entryId, data.favourite)
    captureMutation(owner, 'favourite_datasheet_updated', { favourite: data.favourite })
    return null
  }),
  rememberMatchup: action(schemas.rememberMatchup, async (owner, data) => {
    await app().service.preferencesService.rememberMatchup(owner, data, await previewFactions())
    return null
  }),
  forgetMatchup: action(schemas.forgetMatchup, async (owner, data) => {
    if (await app().service.preferencesService.forgetMatchup(owner, data.shared, await previewFactions()))
      captureMutation(owner, 'combat_simulator_recent_removed')
    return null
  }),
  setAbilityReminder: action(schemas.setAbilityReminder, async (owner, data) => {
    await app().service.preferencesService.setAbilityReminder(owner, data)
    captureMutation(owner, 'ability_reminder_set', { timings: data.timings.length })
    return null
  }),
  removeAbilityReminder: action(schemas.removeAbilityReminder, async (owner, data) => {
    await app().repository.deleteAbilityReminder(owner, data.key)
    captureMutation(owner, 'ability_reminder_removed')
    return null
  }),
  // Folders are tags now, so a folder change an app from before them sends or queued is refused, telling the player to
  // update; the folders it changed stay as they were.
  changeRosterFolders: action(schemas.changeRosterFolders, async () => {
    throw new Response(FOLDERS_ARE_TAGS, { status: 409 })
  }),
  changeRosterTags: action(schemas.changeRosterTags, async (owner, data) => {
    const tags = await app().service.preferencesService.changeRosterTags(owner, data)
    captureMutation(owner, 'roster_tags_changed', {
      change: data.kind,
      tags: rosterTagNames(tags).length,
      tagged: Object.keys(tags.tagged).length,
    })
    return tags
  }),
  setPlayerDefaults: action(schemas.setPlayerDefaults, async (owner, data) => {
    const defaults = await app().service.preferencesService.setPlayerDefaults(owner, data)
    captureMutation(owner, 'player_defaults_set', {
      roster_visibility: defaults.rosterVisibility,
      battle_size: defaults.battleSize,
    })
    return defaults
  }),
  setPushNotifications: action(schemas.setPushNotifications, async (owner, data) => {
    const instance = app()
    const enabled = await instance.service.preferencesService.setPushEnabled(owner, data.enabled)
    captureMutation(owner, 'push_notifications_updated', { enabled })
    return enabled
  }),
  updateOnboardingProgress: action(schemas.updateOnboardingProgress, async (owner, data) => {
    const progress = await app().repository.updateOnboardingProgress(owner, data)
    captureMutation(owner, 'onboarding_task_completed', { task: data.task })
    return onboardingAnswer(progress)
  }),
  requestFriend: action(schemas.requestFriend, async (owner, data) => {
    const result = await app().service.socialService.requestFriend(owner, data.userId)
    captureMutation(owner, 'friend_request_sent')
    return result
  }),
  acceptFriend: action(schemas.acceptFriend, async (owner, data) => {
    const result = await app().service.socialService.acceptFriend(owner, data.userId)
    captureMutation(owner, 'friend_request_accepted')
    return result
  }),
  rejectFriend: action(schemas.rejectFriend, async (owner, data) => {
    const result = await app().service.socialService.rejectFriend(owner, data.userId)
    captureMutation(owner, 'friend_request_rejected')
    return result
  }),
  removeFriend: action(schemas.removeFriend, async (owner, data) => {
    const result = await app().service.socialService.removeFriend(owner, data.userId)
    captureMutation(owner, 'friendship_removed')
    return result
  }),
  acceptFriendInvite: action(schemas.acceptFriendInvite, async (owner, data) => {
    await app().service.socialService.acceptFriendInvite(owner, data.token)
    captureMutation(owner, 'friend_invite_accepted')
    return null
  }),
  createFriendInvite: action(schemas.createFriendInvite, async (owner) => {
    const invite = await app().service.socialService.createFriendInvite(owner)
    captureMutation(owner, 'friend_invite_created')
    return invite
  }),
  cancelFriendInvite: action(schemas.cancelFriendInvite, async (owner) => {
    await app().service.socialService.cancelFriendInvite(owner)
    captureMutation(owner, 'friend_invite_cancelled')
    return null
  }),
  createSealedEvent: action(schemas.createSealedEvent, async (owner, data) => {
    const result = await app().service.sealedEventService.createTournament(owner, data)
    captureSealedEventCreated(owner, data)
    return result
  }),
  joinSealedEvent: action(schemas.joinSealedEvent, async (owner, data) => {
    const status = await app().service.sealedEventService.joinSealedEvent(data.token, owner, data.eventToken)
    captureMutation(owner, 'sealed_event_joined', { status })
    return status
  }),
  addSealedEventEntrants: action(schemas.addSealedEventEntrants, async (owner, data) => {
    const result = await app().service.sealedEventService.addSealedEventEntrants(data.token, owner, data.userIds, data.eventToken)
    captureMutation(owner, 'sealed_event_entrants_added', { count: result.added })
    return result
  }),
  admitSealedEventEntries: action(schemas.admitSealedEventEntries, async (owner, data) => {
    const { admitted } = await app().service.sealedEventService.admitSealedEventEntries(data.token, owner, data.userIds, data.eventToken)
    captureMutation(owner, 'sealed_event_entries_admitted', { count: admitted.length })
    return { admitted: admitted.length }
  }),
  moderateSealedEventEntry: action(schemas.moderateSealedEventEntry, async (owner, data) => {
    await app().service.sealedEventService.moderateSealedEventEntry(data.token, owner, data.userId, data.status, data.eventToken)
    captureMutation(owner, 'sealed_event_entry_moderated', { status: data.status })
    return null
  }),
  submitSealedEventRoster: action(submitRosterSchema, submitSealedEventRoster),
  setSealedEventTeamDisposition: action(schemas.setSealedEventTeamDisposition, async (owner, data) => {
    await app().service.sealedEventService.setSealedEventTeamDisposition(data.token, owner, data.disposition, data.eventToken)
    captureMutation(owner, 'sealed_event_team_disposition_set')
    return null
  }),
  setSealedEventTeamWarlord: action(schemas.setSealedEventTeamWarlord, async (owner, data) => {
    await app().service.sealedEventService.setSealedEventTeamWarlord(data.token, owner, data.userId, data.eventToken)
    captureMutation(owner, 'sealed_event_team_warlord_set')
    return null
  }),
  revealSealedEvent: action(schemas.revealSealedEvent, async (owner, data) => {
    await app().service.sealedEventService.revealSealedEvent(data.token, owner, data.eventToken)
    captureMutation(owner, 'sealed_event_rosters_revealed')
    return null
  }),
  unsealSealedEventRoster: action(schemas.unsealSealedEventRoster, async (owner, data) => {
    await app().service.sealedEventService.unsealSealedEventRoster(data.token, owner, data.userId, data.eventToken)
    captureMutation(owner, 'sealed_event_roster_unsealed')
    return null
  }),
  assignSealedEventRosterRequirement: action(schemas.assignSealedEventRosterRequirement, async (owner, data) => {
    const result = await app().service.sealedEventService.assignSealedEventRosterRequirement(
      data.token,
      owner,
      data.userId,
      data.requiredLimit,
      data.eventToken,
    )
    captureMutation(owner, 'sealed_event_roster_requirement_assigned', { required_limit: result.requiredLimit })
    return null
  }),
  assignSealedEventTeam: action(schemas.assignSealedEventTeam, async (owner, data) => {
    const result = await app().service.sealedEventService.assignSealedEventTeam(data.token, owner, data.userIds, data.eventToken)
    captureMutation(owner, 'sealed_event_team_assigned', { team_size: result.teamSize })
    return null
  }),
  chooseSealedEventSide: action(schemas.chooseSealedEventSide, async (owner, data) => {
    const result = await app().service.sealedEventService.chooseSealedEventSide(data.token, owner, data.side, data.eventToken)
    captureMutation(owner, 'sealed_event_side_chosen', { side: result.side })
    return null
  }),
  updateSealedEvent: action(schemas.updateSealedEvent, async (owner, { token, rule, schedule, clockLimitMinutes, ...details }) => {
    const tournament = details.name === undefined ? undefined : (details as Required<typeof details>)
    const { ruleChanged } = await app().service.sealedEventService.updateSealedEvent(token, owner, {
      details: tournament,
      rule,
      schedule,
      clockLimitMinutes,
    })
    if (tournament)
      captureMutation(owner, 'tournament_updated', {
        visibility: tournament.visibility,
        admission: tournament.admission,
        player_limit_set: tournament.playerLimit !== null,
      })
    if (ruleChanged && rule)
      captureMutation(owner, 'sealed_event_updated', {
        format: rule.format,
        roster_limit: rule.rosterLimit,
      })
    return null
  }),
  deleteSealedEvent: action(schemas.deleteSealedEvent, async (owner, data) => {
    await app().service.sealedEventService.deleteSealedEvent(data.token, owner)
    captureMutation(owner, 'sealed_event_deleted')
    return null
  }),
  deleteBattle: action(schemas.deleteBattle, async (owner, data) => {
    const battleId = await app().service.deleteBattle(data.token, owner)
    captureMutation(owner, 'battle_deleted', { battle_id: battleId })
    return null
  }),
  createBattle: action(schemas.createBattle, async (owner, data) => {
    const result = await app().service.createBattle(owner, data)
    captureBattleCreated(owner, data, result)
    return result
  }),
  createSealedEventBattle: action(schemas.createSealedEventBattle, async (owner, data) => {
    const result = await app().service.sealedEventService.createSealedEventBattle(
      owner,
      data.token,
      data.opponentId,
      data.missionPackId,
      data.eventToken,
      data.allyId,
      data.secondOpponentId,
      fieldedSealedList,
      data.fixtureKey,
    )
    captureSealedEventBattleCreated(owner, result)
    return { token: result.token }
  }),
} satisfies Record<OfflineActionKind, (owner: string, input: unknown) => Promise<unknown>>
