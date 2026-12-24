import type { QueryClient } from '@tanstack/react-query'
import * as server from '../../server/functions'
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
  onboardingKey,
  playerDefaultsKey,
  recentMatchupsKey,
  rosterTagsKey,
} from '../queries/queryKeys'
import { localOwner, localClient, localDocument, hasLocalChanges, rememberDocument } from './localRuntime'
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

/** The answers `accountRead` keeps on the device, which a page can also carry in its own document. */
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

/**
 * Keeps on the device the account answers this page carried, as reading them would have. An edit starts from the device's
 * copy and the app opens on it offline, so a page that rereads nothing must still leave the newest answer there.
 */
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
