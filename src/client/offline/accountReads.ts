import type { QueryClient } from '@tanstack/react-query'
import * as server from './sharedReads'
import { queryResource } from '../../contracts/localState'
import {
  abilityRemindersKey,
  collectionCountsAsKey,
  collectionCountsKey,
  collectionKey,
  collectionProgressKey,
  collectionWishesKey,
  favouriteDatasheetsKey,
  favouriteDetachmentsKey,
  favouriteFactionsKey,
  friendInviteKey,
  friendSealedEventRostersKey,
  friendshipsKey,
  onboardingKey,
  opponentsKey,
  outdatedSealedEventEntriesKey,
  playerDefaultsKey,
  recentMatchupsKey,
  rosterTagsKey,
  sealedEventKey,
  sealedEventRosterKey,
  sealedEventsKey,
} from '../queries/queryKeys'
import { localOwner, localClient, localDocument, localEngine, hasLocalChanges, rememberDocument } from './localRuntime'
import { accountChanged, cachedRead, isOffline } from './reads'

export async function accountRead<T>(key: readonly unknown[], online: () => Promise<T>) {
  const owner = localOwner()?.id
  const resource = queryResource(key)
  const local = await localDocument<T>(resource)
  if (local !== undefined && (isOffline() || (await hasLocalChanges(resource)))) return local
  const result = await cachedRead(key, online, { updateCache: false })
  const saved = await rememberDocument(resource, result, null, owner, undefined, JSON.stringify({ data: local }))
  if (localOwner()?.id !== owner) throw accountChanged()
  const retained = saved ? (saved.data as T) : result
  localClient()?.setQueryData(key, retained)
  return retained
}

export const favouriteFactions = () => accountRead(favouriteFactionsKey(), () => server.favouriteFactions())
export const favouriteDetachments = () => accountRead(favouriteDetachmentsKey(), () => server.favouriteDetachments())
export const favouriteDatasheets = () => accountRead(favouriteDatasheetsKey(), () => server.favouriteDatasheets())
export const onboardingProgress = () => accountRead(onboardingKey(), () => server.onboardingProgress())

// Kept apart from the actions, whose prices and rules a page listing friends would otherwise download before it could show them.
export const friendships = () => cachedRead(friendshipsKey(), () => server.friendships())
export const opponents = () => cachedRead(opponentsKey(), () => server.opponents())
export const listSealedEvents = async (): ReturnType<typeof server.listSealedEvents> => {
  const sealedEvents = await cachedRead(sealedEventsKey(), () => server.listSealedEvents())
  const operations = (await localEngine()?.storage.read())?.operations ?? []
  const deleted = new Set(operations.flatMap(({ kind, resource }) => (kind === 'deleteSealedEvent' ? [resource.slice(13)] : [])))
  return sealedEvents.filter((sealedEvent) => !deleted.has(sealedEvent.token))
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

const KEPT_ANSWERS = [
  abilityRemindersKey,
  collectionCountsAsKey,
  collectionCountsKey,
  collectionKey,
  collectionProgressKey,
  collectionWishesKey,
  favouriteDatasheetsKey,
  favouriteDetachmentsKey,
  favouriteFactionsKey,
  () => friendInviteKey('active'),
  onboardingKey,
  playerDefaultsKey,
  recentMatchupsKey,
  rosterTagsKey,
]

/** An edit starts from the device's copy, so a page that carried its answers must still leave the newest there. */
export async function keepCarriedAnswers(client: QueryClient) {
  const owner = localOwner()?.id
  if (!owner || isOffline()) return
  for (const key of KEPT_ANSWERS) {
    const held = client.getQueryState(key())
    // One marked to be read again is the device's own older copy, or about to be replaced.
    if (held?.data === undefined || held.isInvalidated) continue
    const resource = queryResource(key())
    const local = await localDocument(resource)
    // Leaves a copy that changed meanwhile, or that a waiting change still builds on.
    await rememberDocument(resource, held.data, null, owner, undefined, JSON.stringify({ data: local }))
  }
}
