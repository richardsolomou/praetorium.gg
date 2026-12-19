import { CancelledError } from '@tanstack/react-query'
import { accountRead, favouriteFactions, favouriteDetachments, favouriteDatasheets, onboardingProgress } from './accountReads'
import { boundedProgress, wishMove, withCountsAs, withProgress, withWanted, type CollectionProgress } from '../../core/collection'
import { withEntry, withMember } from '../../core/collections'
import { withFavouriteDetachment, type FavouriteDetachment } from '../../core/favouriteDetachments'
import { hiddenListGameOpen } from '../../core/group'
import { sealedEventTitle, sealedEventWarlordRefusal, sealedEventWarlordValid, waivedWarlordRules } from '../../core/sealedEvent'
import { attemptLocalSync } from './localRuntime'
import { rosterSnapshot } from '../../core/rosterSnapshot'
import { calculateRosterPrice, savedRosterPriceInput } from '../../shared/pricing'
import { unitBattleDetailsIn } from '../../shared/unitBattleDetails'
import { matchingSealedEventBattles } from '../../shared/sealedEventBattleOptions'
import { onboardingProgress as foldOnboarding, type StoredOnboarding } from '../../core/onboarding'
import * as server from '../../server/functions'
import { offlineActionSchemas, type OfflineActionKind } from '../../contracts/offlineActions'
import { localClient, localOwner, localDocument, localEngine, hasLocalChanges, hasSyncableChanges, queueLocal } from './localRuntime'
import { localConstruction } from './construction'
import type { LocalRoster } from './localRuntime'
import { queryResource } from '../../contracts/localState'
import { cachedRead, isOffline } from './reads'
import type { LocalDocumentUpdate } from './syncEngine'
import {
  collectionCountsKey,
  collectionKey,
  collectionProgressKey,
  collectionWishesKey,
  collectionCountsAsKey,
  favouriteDatasheetsKey,
  favouriteDetachmentsKey,
  favouriteFactionsKey,
  fieldedDatasheetsKey,
  wishlistSuggestionsKey,
  ownRosterSuggestionsKey,
  friendInviteKey,
  friendshipsKey,
  sealedEventKey,
  sealedEventRosterKey,
  sealedEventsKey,
  meKey,
  onboardingKey,
  opponentsKey,
  friendSealedEventRostersKey,
  outdatedSealedEventEntriesKey,
  playerDefaultsKey,
  rosterTagsKey,
  recentMatchupsKey,
  abilityRemindersKey,
} from '../queries/queryKeys'
import type { RecentMatchup } from '../../core/recentMatchups'
import { withAbilityReminder, type AbilityReminder } from '../../core/reminders'
import { applyRosterTagChange, NO_ROSTER_TAGS, tagsFromFolders, type RosterTags } from '../../core/rosterTags'
import { withoutRecentMatchup, withRecentMatchup } from '../../contracts/recentMatchups'
import { onboardingAnswer } from '../../contracts/onboarding'
import { OfflineRefusal } from './offlineRefusal'

export const collection = () => accountRead(collectionKey(), () => server.collection())
export const collectionCounts = () => accountRead(collectionCountsKey(), () => server.collectionCounts())
export const collectionProgress = () => accountRead(collectionProgressKey(), () => server.collectionProgress())
export const collectionWishes = () => accountRead(collectionWishesKey(), () => server.collectionWishes())
export const collectionCountsAs = () => accountRead(collectionCountsAsKey(), () => server.collectionCountsAs())
export const fieldedDatasheets = () => cachedRead(fieldedDatasheetsKey(), () => server.fieldedDatasheets())
export const wishlistSuggestions = () => cachedRead(wishlistSuggestionsKey(), () => server.wishlistSuggestions())
export const ownRosterSuggestions = () => cachedRead(ownRosterSuggestionsKey(), () => server.ownRosterSuggestions())
export const recentMatchups = () => accountRead(recentMatchupsKey(), () => server.recentMatchups())
export const abilityReminders = () => accountRead(abilityRemindersKey(), () => server.abilityReminders())
/** The alerts a list fielded on this device carries: the ones it last read or set, and none if it never read them. */
export const savedAbilityReminders = async () => (await localDocument<AbilityReminder[]>(queryResource(abilityRemindersKey()))) ?? []
export const playerDefaults = () => accountRead(playerDefaultsKey(), () => server.playerDefaults())
/** This device's saved tags, or, when it saved only folders before tags, those folders as tags. */
const savedRosterTags = async () => {
  const tags = await localDocument<RosterTags>(queryResource(rosterTagsKey()))
  if (tags) return tags
  const folders = await localDocument<unknown>(queryResource(['roster-folders']))
  return folders ? tagsFromFolders(folders) : undefined
}
/** A failed read answers this account's saved tags when the device holds them, so the library keeps its tags. */
export const rosterTags = async () => {
  try {
    return await accountRead(rosterTagsKey(), () => server.rosterTags())
  } catch (error) {
    const saved = await savedRosterTags()
    // A changed account cancels the read rather than answering the new account's copy.
    if (saved === undefined || error instanceof CancelledError) throw error
    return saved
  }
}
export const friendships = () => cachedRead(friendshipsKey(), () => server.friendships())
export const opponents = () => cachedRead(opponentsKey(), () => server.opponents())
export const listSealedEvents = async (): ReturnType<typeof server.listSealedEvents> => {
  const sealedEvents = await cachedRead(sealedEventsKey(), () => server.listSealedEvents())
  const state = await localEngine()?.storage.read()
  const byToken = new Map(sealedEvents.map((sealedEvent) => [sealedEvent.token, sealedEvent]))
  for (const operation of state?.operations ?? []) {
    if (operation.kind === 'deleteSealedEvent') {
      byToken.delete(operation.resource.slice(13))
      continue
    }
    if (operation.kind !== 'createSealedEvent') continue
    const draft = state?.documents[operation.resource]?.data as Awaited<ReturnType<typeof server.openSealedEvent>>
    if (!draft) continue
    const accepted = draft.entries.filter((entry) => entry.status === 'accepted').length
    byToken.set(draft.token, {
      ...draft,
      tournament: draft.tournament && { ...draft.tournament, adminIds: draft.tournament.admins.map((admin) => admin.id) },
      personal: true,
      pastAt: null,
      entrantCount: accepted,
      currentEntrantCount: draft.entries.length,
      ownEntry: null,
    })
  }
  return [...byToken.values()].sort((a, b) => b.createdAt - a.createdAt)
}
export const activeFriendInvite = () => accountRead(friendInviteKey('active'), () => server.activeFriendInvite())
export const friendInvite = (args: Parameters<typeof server.friendInvite>[0]) =>
  cachedRead(friendInviteKey(args.data.token), () => server.friendInvite(args))
export const openSealedEventRoster = (args: Parameters<typeof server.openSealedEventRoster>[0]) =>
  cachedRead(sealedEventRosterKey(args.data.token, args.data.eventToken, args.data.userId), () => server.openSealedEventRoster(args))
export const listFriendSealedEventRosters = () => cachedRead(friendSealedEventRostersKey(), () => server.listFriendSealedEventRosters())
export const outdatedSealedEventEntriesForRoster = (args: Parameters<typeof server.outdatedSealedEventEntriesForRoster>[0]) =>
  cachedRead(outdatedSealedEventEntriesKey(args.data.rosterId), () => server.outdatedSealedEventEntriesForRoster(args))
export const openSealedEvent = async (args: Parameters<typeof server.openSealedEvent>[0]): ReturnType<typeof server.openSealedEvent> => {
  const resource = `sealed-event:${args.data.token}`
  const draft = await localDocument<Awaited<ReturnType<typeof server.openSealedEvent>>>(resource)
  if (
    (await localEngine()?.storage.read())?.operations.some(
      (operation) => operation.resource === resource && operation.kind === 'deleteSealedEvent',
    )
  )
    return null
  if (draft && (!args.data.eventToken || args.data.eventToken === draft.eventToken) && (await hasLocalChanges(resource))) return draft
  return cachedRead(sealedEventKey(args.data.token, args.data.eventToken), () => server.openSealedEvent(args))
}

function deferredForAccount(waitForSync = true) {
  const owner = localOwner()?.id
  return async (
    kind: OfflineActionKind,
    input: unknown,
    resource: string,
    data?: unknown,
    {
      identifiers = {},
      dependencies,
      update,
    }: { identifiers?: Record<string, string>; dependencies?: string[]; update?: LocalDocumentUpdate } = {},
  ) => {
    const normalized = offlineActionSchemas[kind].parse(input)
    const operation = await queueLocal(kind, { input: normalized, identifiers }, resource, {
      data,
      dependencies,
      owner,
      update,
    })
    if (waitForSync && navigator.onLine) {
      await attemptLocalSync()
      if (localOwner()?.id !== owner) throw new Error('The account changed while saving this action.')
      const saved = (await localEngine()?.storage.read())?.operations.find((candidate) => candidate.id === operation.id)
      if (saved && saved.status !== 'pending') throw new Error(saved.message || 'Review this saved action before continuing.')
    }
  }
}

function queuedAction<Args extends { data: object }, Result>(
  online: () => (args: Args) => Promise<Result>,
  kind: OfflineActionKind,
  resource: (data: Args['data']) => string,
  answer: Result,
) {
  return async (args: Args): Promise<Result> => {
    const defer = deferredForAccount()
    if (!localEngine()) return online()(args)
    await defer(kind, args.data, resource(args.data))
    return answer
  }
}

export async function setOwned(args: Parameters<typeof server.setOwned>[0]): ReturnType<typeof server.setOwned> {
  const owner = localOwner()?.id
  if (!localEngine()) return server.setOwned(args)
  const input = offlineActionSchemas.setOwned.parse(args.data)
  const resource = queryResource(collectionKey())
  const owned = (await localDocument<string[]>(resource)) ?? (await collection())
  await queueLocal('setOwned', { input, identifiers: {} }, resource, {
    owner,
    update: (current) => withMember((current as typeof owned | undefined) ?? owned, input.entryId, input.owned),
    relatedUpdates: input.owned
      ? undefined
      : {
          [queryResource(collectionCountsKey())]: (current) => withoutEntry(current, input.entryId),
          [queryResource(collectionProgressKey())]: (current) => withoutEntry(current, input.entryId),
          [queryResource(collectionCountsAsKey())]: (current) => withoutEntry(current, input.entryId),
        },
  })
  return undefined
}
const withoutEntry = (current: unknown, entryId: string) =>
  current ? withEntry(current as Record<string, unknown>, entryId, undefined) : undefined
export async function setCollectionModels(
  args: Parameters<typeof server.setCollectionModels>[0],
): ReturnType<typeof server.setCollectionModels> {
  const owner = localOwner()?.id
  if (!localEngine()) return server.setCollectionModels(args)
  const input = offlineActionSchemas.setCollectionModels.parse(args.data)
  const resource = queryResource(collectionCountsKey())
  const counts = (await localDocument<Record<string, number>>(resource)) ?? (await collectionCounts())
  await queueLocal('setCollectionModels', { input, identifiers: {} }, resource, {
    owner,
    update: (current) => ({ ...(current ?? counts), [input.entryId]: input.models }),
    relatedUpdates: {
      [queryResource(collectionProgressKey())]: (current) => {
        const saved = current as Record<string, CollectionProgress> | undefined
        const progress = saved?.[input.entryId]
        return progress ? { ...saved, [input.entryId]: boundedProgress(input.models, progress) } : current
      },
    },
  })
}
export async function setCollectionProgress(
  args: Parameters<typeof server.setCollectionProgress>[0],
): ReturnType<typeof server.setCollectionProgress> {
  const defer = deferredForAccount(false)
  if (!localEngine()) return server.setCollectionProgress(args)
  const progress =
    (await localDocument<Record<string, CollectionProgress>>(queryResource(collectionProgressKey()))) ?? (await collectionProgress())
  await defer('setCollectionProgress', args.data, queryResource(collectionProgressKey()), undefined, {
    update: (current) => withProgress((current as typeof progress | undefined) ?? progress, args.data),
  })
}
export async function setCollectionCountsAs(
  args: Parameters<typeof server.setCollectionCountsAs>[0],
): ReturnType<typeof server.setCollectionCountsAs> {
  const defer = deferredForAccount(false)
  if (!localEngine()) return server.setCollectionCountsAs(args)
  const saved = (await localDocument<Record<string, string[]>>(queryResource(collectionCountsAsKey()))) ?? (await collectionCountsAs())
  await defer('setCollectionCountsAs', args.data, queryResource(collectionCountsAsKey()), undefined, {
    update: (current) => withCountsAs((current as typeof saved | undefined) ?? saved, args.data),
  })
}
export async function setCollectionWanted(
  args: Parameters<typeof server.setCollectionWanted>[0],
): ReturnType<typeof server.setCollectionWanted> {
  const defer = deferredForAccount(false)
  if (!localEngine()) return server.setCollectionWanted(args)
  const wishes = (await localDocument<Record<string, number>>(queryResource(collectionWishesKey()))) ?? (await collectionWishes())
  await defer('setCollectionWanted', args.data, queryResource(collectionWishesKey()), undefined, {
    update: (current) => withWanted((current as typeof wishes | undefined) ?? wishes, args.data),
  })
}
/** Moves wanted models onto the shelf as one saved action, refused here when it would lose a model as the server refuses it. */
export async function moveCollectionWishes(
  args: Parameters<typeof server.moveCollectionWishes>[0],
): ReturnType<typeof server.moveCollectionWishes> {
  const owner = localOwner()?.id
  if (!localEngine()) return server.moveCollectionWishes(args)
  const input = offlineActionSchemas.moveCollectionWishes.parse(args.data)
  const ownedResource = queryResource(collectionKey())
  const countsResource = queryResource(collectionCountsKey())
  const wishesResource = queryResource(collectionWishesKey())
  const owned = (await localDocument<string[]>(ownedResource)) ?? (await collection())
  const counts = (await localDocument<Record<string, number>>(countsResource)) ?? (await collectionCounts())
  const wishes = (await localDocument<Record<string, number>>(wishesResource)) ?? (await collectionWishes())
  // An owned datasheet with no count saved yet holds one model.
  const onShelf = owned.includes(input.entryId) ? (counts[input.entryId] ?? 1) : 0
  const moved = wishMove({ onShelf, wanted: wishes[input.entryId] ?? 0 }, input.models)
  if ('refusal' in moved) throw new Error(moved.refusal)
  // Queued on the wishlist so later wishlist edits, built on the lowered count, wait behind it and go with it when it is
  // discarded. That order needs no field an older mobile shell would drop from the saved queue.
  await queueLocal('moveCollectionWishes', { input, identifiers: {} }, wishesResource, {
    owner,
    update: (current) => withWanted((current as typeof wishes | undefined) ?? wishes, { entryId: input.entryId, wanted: moved.wanted }),
    relatedUpdates: {
      [ownedResource]: (current) => withMember((current as typeof owned | undefined) ?? owned, input.entryId, true),
      [countsResource]: (current) => ({ ...(current ?? counts), [input.entryId]: moved.onShelf }),
    },
  })
}
export async function setFavouriteFaction(
  args: Parameters<typeof server.setFavouriteFaction>[0],
): ReturnType<typeof server.setFavouriteFaction> {
  const defer = deferredForAccount(false)
  if (!localEngine()) return server.setFavouriteFaction(args)
  const favourites = (await localDocument<string[]>(queryResource(favouriteFactionsKey()))) ?? (await favouriteFactions())
  await defer('setFavouriteFaction', args.data, queryResource(favouriteFactionsKey()), undefined, {
    update: (current) => withMember((current as typeof favourites | undefined) ?? favourites, args.data.catalogueId, args.data.favourite),
  })
  return null
}
export async function setFavouriteDetachment(
  args: Parameters<typeof server.setFavouriteDetachment>[0],
): ReturnType<typeof server.setFavouriteDetachment> {
  const defer = deferredForAccount(false)
  if (!localEngine()) return server.setFavouriteDetachment(args)
  const favourites =
    (await localDocument<FavouriteDetachment[]>(queryResource(favouriteDetachmentsKey()))) ?? (await favouriteDetachments())
  await defer('setFavouriteDetachment', args.data, queryResource(favouriteDetachmentsKey()), undefined, {
    update: (current) => withFavouriteDetachment((current as typeof favourites | undefined) ?? favourites, args.data),
  })
  return null
}
export async function setFavouriteDatasheet(
  args: Parameters<typeof server.setFavouriteDatasheet>[0],
): ReturnType<typeof server.setFavouriteDatasheet> {
  const defer = deferredForAccount(false)
  if (!localEngine()) return server.setFavouriteDatasheet(args)
  const favourites = (await localDocument<string[]>(queryResource(favouriteDatasheetsKey()))) ?? (await favouriteDatasheets())
  await defer('setFavouriteDatasheet', args.data, queryResource(favouriteDatasheetsKey()), undefined, {
    update: (current) => withMember((current as typeof favourites | undefined) ?? favourites, args.data.entryId, args.data.favourite),
  })
  return null
}
export async function rememberMatchup(args: Parameters<typeof server.rememberMatchup>[0]): ReturnType<typeof server.rememberMatchup> {
  const defer = deferredForAccount(false)
  if (!localEngine()) return server.rememberMatchup(args)
  const input = offlineActionSchemas.rememberMatchup.parse(args.data)
  const recent = (await localDocument<RecentMatchup[]>(queryResource(recentMatchupsKey()))) ?? (await recentMatchups())
  await defer('rememberMatchup', input, queryResource(recentMatchupsKey()), undefined, {
    update: (current) => withRecentMatchup((current as RecentMatchup[] | undefined) ?? recent, input),
  })
  return null
}
export async function forgetMatchup(args: Parameters<typeof server.forgetMatchup>[0]): ReturnType<typeof server.forgetMatchup> {
  const defer = deferredForAccount(false)
  if (!localEngine()) return server.forgetMatchup(args)
  const recent = (await localDocument<RecentMatchup[]>(queryResource(recentMatchupsKey()))) ?? (await recentMatchups())
  await defer('forgetMatchup', args.data, queryResource(recentMatchupsKey()), undefined, {
    update: (current) => withoutRecentMatchup((current as RecentMatchup[] | undefined) ?? recent, args.data.shared),
  })
  return null
}
export async function setAbilityReminder(
  args: Parameters<typeof server.setAbilityReminder>[0],
): ReturnType<typeof server.setAbilityReminder> {
  const defer = deferredForAccount()
  if (!localEngine()) return server.setAbilityReminder(args)
  const input = offlineActionSchemas.setAbilityReminder.parse(args.data)
  const saved = (await localDocument<AbilityReminder[]>(queryResource(abilityRemindersKey()))) ?? (await abilityReminders())
  await defer('setAbilityReminder', input, queryResource(abilityRemindersKey()), undefined, {
    update: (current) => withAbilityReminder((current as AbilityReminder[] | undefined) ?? saved, input),
  })
  return null
}
export async function removeAbilityReminder(
  args: Parameters<typeof server.removeAbilityReminder>[0],
): ReturnType<typeof server.removeAbilityReminder> {
  const defer = deferredForAccount()
  if (!localEngine()) return server.removeAbilityReminder(args)
  const saved = (await localDocument<AbilityReminder[]>(queryResource(abilityRemindersKey()))) ?? (await abilityReminders())
  await defer('removeAbilityReminder', args.data, queryResource(abilityRemindersKey()), undefined, {
    update: (current) => ((current as AbilityReminder[] | undefined) ?? saved).filter((reminder) => reminder.key !== args.data.key),
  })
  return null
}
export async function changeRosterTags(args: Parameters<typeof server.changeRosterTags>[0]): ReturnType<typeof server.changeRosterTags> {
  if (!localEngine()) return server.changeRosterTags(args)
  const { expectedOwner, ...input } = args.data
  // The account can change while the offline adapter is loading, before it captures the queue owner.
  if (expectedOwner !== undefined && localOwner()?.id !== expectedOwner)
    throw new Error('Another account signed in, so that tag change was not saved.')
  const defer = deferredForAccount(false)
  const change = offlineActionSchemas.changeRosterTags.parse(input)
  const resource = queryResource(rosterTagsKey())
  const saved = (await savedRosterTags()) ?? NO_ROSTER_TAGS
  // The server applies the change to what it holds then, so the tags kept here only show it until the next read.
  await defer('changeRosterTags', change, resource, undefined, {
    update: (current) => applyRosterTagChange((current as RosterTags | undefined) ?? saved, change),
  })
  return applyRosterTagChange(saved, change)
}
export async function setPlayerDefaults(args: Parameters<typeof server.setPlayerDefaults>[0]): ReturnType<typeof server.setPlayerDefaults> {
  const defer = deferredForAccount()
  if (!localEngine()) return server.setPlayerDefaults(args)
  const next = offlineActionSchemas.setPlayerDefaults.parse(args.data)
  await defer('setPlayerDefaults', next, queryResource(playerDefaultsKey()), next)
  return next
}
export async function createFriendInvite(): ReturnType<typeof server.createFriendInvite> {
  const defer = deferredForAccount()
  if (!localEngine()) return server.createFriendInvite()
  const token = crypto.randomUUID()
  await defer('createFriendInvite', {}, queryResource(friendInviteKey('active')), token, { identifiers: { inviteToken: token } })
  return { token }
}
export async function cancelFriendInvite(): ReturnType<typeof server.cancelFriendInvite> {
  const defer = deferredForAccount()
  if (!localEngine()) return server.cancelFriendInvite()
  await defer('cancelFriendInvite', {}, queryResource(friendInviteKey('active')), null)
  return null
}

export async function createSealedEvent(args: Parameters<typeof server.createSealedEvent>[0]): ReturnType<typeof server.createSealedEvent> {
  const defer = deferredForAccount()
  if (!localEngine()) return server.createSealedEvent(args)
  const input = offlineActionSchemas.createSealedEvent.parse(args.data)
  const identifiers = {
    tournamentId: crypto.randomUUID(),
    tournamentToken: crypto.randomUUID(),
    eventId: crypto.randomUUID(),
    eventToken: crypto.randomUUID(),
  }
  const me = localClient()!.getQueryData<{ id: string; name: string; image: string | null; colour: string | null }>(meKey())!
  const now = Date.now()
  const draft: NonNullable<Awaited<ReturnType<typeof server.openSealedEvent>>> = {
    kind: 'tournament',
    battlefields: [],
    roundEndsAt: null,
    scheduleFirst: false,
    clockLimitMinutes: input.clockLimitMinutes,
    token: identifiers.tournamentToken,
    eventToken: identifiers.eventToken,
    createdAt: now,
    tournament: {
      name: input.name,
      description: input.description,
      visibility: input.visibility,
      admission: input.admission,
      playerLimit: input.playerLimit,
      ownerId: me.id,
      ownerName: me.name,
      ownerImage: me.image,
      ownerColour: me.colour,
      admins: [],
    },
    group: null,
    organizer: true,
    format: input.format,
    rosterLimit: input.rosterLimit,
    allowances: input.allowances,
    revealedAt: null,
    revealedByName: null,
    rounds: input.rounds ?? null,
    teams: input.teams ?? null,
    squads: [],
    squadMatches: [],
    pointsBudget: input.pointsBudget ?? null,
    soloPoints: input.soloPoints ?? null,
    allyPoints: input.allyPoints ?? null,
    sharedPoints: input.sharedPoints ?? false,
    playsAt: input.schedule?.playsAt ?? null,
    sealBy: input.schedule?.sealBy ?? null,
    remindedAt: null,
    pairings: [],
    occupiedCount: 0,
    entries: [],
  }
  await defer('createSealedEvent', input, `sealed-event:${identifiers.tournamentToken}`, draft, { identifiers })
  return { token: identifiers.tournamentToken, eventToken: identifiers.eventToken }
}
export const requestFriend = queuedAction(
  () => server.requestFriend,
  'requestFriend',
  (data) => `friend:${data.userId}`,
  undefined,
)

export const acceptFriend = queuedAction(
  () => server.acceptFriend,
  'acceptFriend',
  (data) => `friend:${data.userId}`,
  undefined,
)

export const rejectFriend = queuedAction(
  () => server.rejectFriend,
  'rejectFriend',
  (data) => `friend:${data.userId}`,
  undefined,
)

export const removeFriend = queuedAction(
  () => server.removeFriend,
  'removeFriend',
  (data) => `friend:${data.userId}`,
  undefined,
)

export const acceptFriendInvite = queuedAction(
  () => server.acceptFriendInvite,
  'acceptFriendInvite',
  (data) => `invite:${data.token}`,
  null,
)

export const joinSealedEvent = queuedAction(
  () => server.joinSealedEvent,
  'joinSealedEvent',
  (data) => `sealed-event:${data.token}`,
  'pending',
)

export const addSealedEventEntrants = queuedAction(
  () => server.addSealedEventEntrants,
  'addSealedEventEntrants',
  (data) => `sealed-event:${data.token}`,
  { added: 0 },
)

export const admitSealedEventEntries = queuedAction(
  () => server.admitSealedEventEntries,
  'admitSealedEventEntries',
  (data) => `sealed-event:${data.token}`,
  {
    admitted: 0,
  },
)

export const moderateSealedEventEntry = queuedAction(
  () => server.moderateSealedEventEntry,
  'moderateSealedEventEntry',
  (data) => `sealed-event:${data.token}`,
  null,
)

export async function submitSealedEventRoster(
  args: Parameters<typeof server.submitSealedEventRoster>[0],
): ReturnType<typeof server.submitSealedEventRoster> {
  const defer = deferredForAccount()
  if (!localEngine()) return server.submitSealedEventRoster(args)
  const resources = [`roster:${args.data.rosterId}`, `sealed-event:${args.data.token}`]
  const pending = async () => (await Promise.all(resources.map(hasSyncableChanges))).some(Boolean)
  // Online, the server seals its own copy once this device's changes land, so older army data or an older copy of the
  // list on this device cannot refuse the seal; only an offline seal is held to what the device captured.
  if (navigator.onLine && (await pending())) await attemptLocalSync()
  if (navigator.onLine && !(await pending())) return server.submitSealedEventRoster(args)
  const roster = await localDocument<LocalRoster>(`roster:${args.data.rosterId}`)
  const construction = roster ? await localConstruction(roster.catalogueId) : null
  if (!roster || !construction) {
    if (navigator.onLine) return server.submitSealedEventRoster(args)
    throw new OfflineRefusal('Save this roster and army data on this device before sealing it offline.')
  }
  const priced = calculateRosterPrice(savedRosterPriceInput(roster), construction.catalogue, construction.rules)
  if (!priced) throw new Error('Army data is unavailable.')
  const snapshot = rosterSnapshot(
    roster,
    priced,
    unitBattleDetailsIn(
      construction.catalogue,
      roster.catalogueId,
      roster.picks.map((pick) => pick.entryId),
    ),
  )
  // The event decides whether a waived Warlord is allowed; the server answers that once the seal syncs.
  if (!waivedWarlordRules(snapshot).length && !sealedEventWarlordValid(snapshot)) throw new Error(sealedEventWarlordRefusal(snapshot))
  await defer(
    'submitSealedEventRoster',
    { ...args.data, capturedRoster: roster, catalogueRevision: construction.catalogue.index.revision },
    `sealed-event:${args.data.token}`,
    undefined,
    { dependencies: [`roster:${args.data.rosterId}`] },
  )
  return null
}

export const revealSealedEvent = queuedAction(
  () => server.revealSealedEvent,
  'revealSealedEvent',
  (data) => `sealed-event:${data.token}`,
  null,
)

export const unsealSealedEventRoster = queuedAction(
  () => server.unsealSealedEventRoster,
  'unsealSealedEventRoster',
  (data) => `sealed-event:${data.token}`,
  null,
)

export const assignSealedEventRosterRequirement = queuedAction(
  () => server.assignSealedEventRosterRequirement,
  'assignSealedEventRosterRequirement',
  (data) => `sealed-event:${data.token}`,
  null,
)

export const chooseSealedEventSide = queuedAction(
  () => server.chooseSealedEventSide,
  'chooseSealedEventSide',
  (data) => `sealed-event:${data.token}`,
  null,
)

export async function assignSealedEventTeam(
  args: Parameters<typeof server.assignSealedEventTeam>[0],
): ReturnType<typeof server.assignSealedEventTeam> {
  const defer = deferredForAccount()
  if (!localEngine()) return server.assignSealedEventTeam(args)
  await defer('assignSealedEventTeam', args.data, `sealed-event:${args.data.token}`, undefined, {
    identifiers: { teamId: crypto.randomUUID() },
  })
  return null
}

export const updateSealedEvent = queuedAction(
  () => server.updateSealedEvent,
  'updateSealedEvent',
  (data) => `sealed-event:${data.token}`,
  null,
)

export const deleteSealedEvent = queuedAction(
  () => server.deleteSealedEvent,
  'deleteSealedEvent',
  (data) => `sealed-event:${data.token}`,
  null,
)

export async function deleteBattle(args: Parameters<typeof server.deleteBattle>[0]): ReturnType<typeof server.deleteBattle> {
  const defer = deferredForAccount()
  if (!localEngine()) return server.deleteBattle(args)
  await defer('deleteBattle', args.data, `battle:${args.data.token}`, null)
  return null
}

export async function updateOnboardingProgress(
  args: Parameters<typeof server.updateOnboardingProgress>[0],
): ReturnType<typeof server.updateOnboardingProgress> {
  const defer = deferredForAccount()
  if (!localEngine()) return server.updateOnboardingProgress(args)
  const input = offlineActionSchemas.updateOnboardingProgress.parse(args.data)
  const current = await onboardingProgress()
  const facts = {
    roster: current.completedTasks.includes('roster'),
    friend: current.completedTasks.includes('friend'),
    battle: current.completedTasks.includes('battle'),
    tournament: current.completedTasks.includes('tournament'),
  }
  const stored: StoredOnboarding = {
    tasks: [...new Set<string>([...current.completedTasks, input.task])].map((task) => ({
      task,
      state: 'completed' as const,
    })),
  }
  const next = onboardingAnswer(foldOnboarding(stored, facts))
  await defer('updateOnboardingProgress', input, queryResource(onboardingKey()), next)
  return next
}

export async function sealedEventBattleOptions(
  args: Parameters<typeof server.sealedEventBattleOptions>[0],
): ReturnType<typeof server.sealedEventBattleOptions> {
  if (!localEngine()) return server.sealedEventBattleOptions(args)
  // Matching from saved copies reads every event one by one, so it is only worth doing when the server cannot answer.
  if (!isOffline())
    try {
      return await server.sealedEventBattleOptions(args)
    } catch {
      /* Fall back to the saved copies. */
    }
  const owner = localOwner()!
  const sealedEvents = await listSealedEvents()
  const candidates = await Promise.all(
    sealedEvents
      .filter((sealedEvent) => sealedEvent.personal && hiddenListGameOpen({ pastAt: sealedEvent.pastAt ?? null }, Date.now()))
      .map(async (summary) => {
        const sealedEvent = await openSealedEvent({ data: { token: summary.token } })
        return sealedEvent?.revealedAt
          ? {
              ...sealedEvent,
              name: sealedEventTitle(sealedEvent),
              entries: sealedEvent.entries.filter((entry) => entry.status === 'accepted' && entry.submitted),
            }
          : null
      }),
  )
  return matchingSealedEventBattles(
    candidates.filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null),
    owner.id,
    args.data,
  )
}
