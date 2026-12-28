import { partialMatchKey, type Query, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { MAX_LOCAL_OPERATIONS, type LocalOperation } from '../contracts/localState'
import type { OfflineActionKind } from '../contracts/offlineActions'
import { adminKey, battleKey, reportKey } from './queries/queryKeys'

/** Keyed by the scopes the server publishes. */
const queryFamilies = {
  rosters: [
    'roster-bootstrap',
    'roster-access',
    'shared-roster',
    'saved-roster-summaries',
    'home-rosters',
    'saved-roster-page',
    // An open History pane reads its versions again with each save, sync or restore, from this device or another.
    'roster-history',
    'saved-roster-changed-ids',
    'roster-changes',
    'saved-roster-loadout-datasheets',
    'player-rosters',
    'player-profile',
    'discovered-rosters',
    'roster-view-counts',
    'roster-loans',
    'rosters-lent-to-me',
    'outdated-sealed-event-entries',
    'unit-loadouts',
    'sealed-event-roster-sharing',
    'own-roster-suggestions',
    'achievement-news',
    'saved-lists',
  ],
  collection: [
    'collection',
    'collection-counts',
    'collection-progress',
    'collection-wishes',
    'collection-counts-as',
    'collection-photos',
    'collection-photo-shows',
    'collection-profile',
    'datasheet-photos',
    'achievement-news',
  ],
  favourites: ['favourite-factions', 'favourite-detachments', 'favourite-datasheets', 'achievement-news'],
  'saved-lists': ['saved-lists', 'saved-list-keys'],
  'deployment-plans': ['deployment-plans', 'deployment-plan'],
  friends: [
    'friendships',
    'friend-battles',
    'battle-counts',
    'opponents',
    'player-profile',
    'player-search',
    'roster-view-counts',
    'achievement-news',
  ],
  invites: ['friend-invite'],
  onboarding: ['onboarding'],
  settings: [
    'notification-settings',
    'player-defaults',
    'ability-reminders',
    'public-battles',
    'friend-battles',
    'played-armies',
    'saved-lists',
    'roster-view-counts',
    'trending-rosters',
    'roster-tags',
    'achievement-news',
  ],
  'sealed-events': [
    'sealed-events',
    'sealed-event',
    'sealed-event-roster',
    'sealed-event-roster-sharing',
    'sealed-event-battles',
    'sealed-event-battle-options',
    'friend-sealed-event-rosters',
    'opponents',
    'achievement-news',
    // A deleted sealed event or group takes its notices with it.
    'notifications',
  ],
  groups: ['groups', 'group', 'group-standings', 'group-league', 'battle-groups', 'achievement-news', 'notifications'],
  // Standings and rankings change only when a battle finishes, which the public standings signal reports, and counts
  // follow the reader's own signals (`battleCountsQuery`).
  battles: [
    'battles',
    'battle-counts',
    'public-battles',
    'friend-battles',
    'player-profile',
    'sealed-event-battles',
    'played-armies',
    'saved-lists',
    'roster-view-counts',
    'trending-rosters',
    'battle-groups',
    'saved-roster-plays',
  ],
  simulator: ['recent-matchups', 'achievement-news'],
  // Medals can be earned by someone else's hand, such as a like.
  achievements: ['achievement-news', 'player-achievements'],
  notifications: ['notifications'],
} as const

const publicQueryFamilies = {
  'discover-activity': ['discover-activity'],
  collection: ['collection-profile', 'datasheet-photos', 'player-achievements'],
  // An open battle follows its own signal, or polls while it has none, so every command elsewhere does not refetch it.
  battles: ['public-battles', 'friend-battles', 'player-profile', 'sealed-event-battles'],
  standings: [
    'standings',
    'player-rankings',
    'player-achievements',
    'group-standings',
    'group-league',
    'saved-roster-plays',
    'played-armies',
    'saved-lists',
    'roster-view-counts',
    'trending-rosters',
  ],
  rosters: [
    'player-rosters',
    'shared-roster',
    'roster-access',
    'discovered-rosters',
    'roster-view-counts',
    'trending-rosters',
    'saved-lists',
  ],
  'sealed-events': [
    'sealed-events',
    'sealed-event',
    'sealed-event-roster',
    'sealed-event-roster-sharing',
    'sealed-event-battles',
    'player-achievements',
  ],
  groups: ['groups', 'group', 'group-standings', 'group-league', 'battle-groups', 'player-achievements'],
  invites: ['friend-invite'],
  opponents: ['opponents', 'player-search'],
} as const

type ProductScope = keyof typeof queryFamilies

const followRosterSignals = new Set<string>([
  'discovered-rosters',
  'roster-view-counts',
  'roster-loans',
  'rosters-lent-to-me',
  'saved-lists',
])
/** Live roster signals refresh discovery and loans, so the write does not wait on them. */
export const savedRosterFamilies = new Set<string>(queryFamilies.rosters.filter((family) => !followRosterSignals.has(family)))

const operationScopes = {
  saveRoster: ['rosters'],
  deleteRoster: ['rosters'],
  changeRosterFolders: ['settings'],
  changeRosterTags: ['settings'],
  battleCommand: ['battles'],
  setOwned: ['collection'],
  setCollectionModels: ['collection'],
  setCollectionProgress: ['collection'],
  setCollectionWanted: ['collection'],
  moveCollectionWishes: ['collection'],
  setCollectionCountsAs: ['collection'],
  setFavouriteFaction: ['favourites'],
  setFavouriteDetachment: ['favourites'],
  setFavouriteDatasheet: ['favourites'],
  rememberMatchup: ['simulator'],
  forgetMatchup: ['simulator'],
  setAbilityReminder: ['settings'],
  removeAbilityReminder: ['settings'],
  setPlayerDefaults: ['settings'],
  setPushNotifications: ['settings'],
  updateOnboardingProgress: ['onboarding'],
  requestFriend: ['friends'],
  acceptFriend: ['friends'],
  rejectFriend: ['friends'],
  removeFriend: ['friends'],
  acceptFriendInvite: ['friends', 'invites'],
  createFriendInvite: ['invites'],
  cancelFriendInvite: ['invites'],
  createSealedEvent: ['sealed-events'],
  joinSealedEvent: ['sealed-events'],
  addSealedEventEntrants: ['sealed-events'],
  admitSealedEventEntries: ['sealed-events'],
  moderateSealedEventEntry: ['sealed-events'],
  submitSealedEventRoster: ['sealed-events'],
  setSealedEventTeamDisposition: ['sealed-events'],
  setSealedEventTeamWarlord: ['sealed-events'],
  revealSealedEvent: ['sealed-events'],
  unsealSealedEventRoster: ['sealed-events'],
  assignSealedEventRosterRequirement: ['sealed-events'],
  assignSealedEventTeam: ['sealed-events'],
  chooseSealedEventSide: ['sealed-events'],
  updateSealedEvent: ['sealed-events'],
  deleteSealedEvent: ['sealed-events'],
  deleteBattle: ['battles'],
  createBattle: ['battles'],
  createSealedEventBattle: ['battles', 'sealed-events'],
} as const satisfies Record<OfflineActionKind | 'saveRoster' | 'deleteRoster' | 'battleCommand', readonly ProductScope[]>

export const inFamilies =
  (families: ReadonlySet<string>) =>
  ({ queryKey }: { queryKey: QueryKey }) =>
    families.has(queryKey[0] as string)

const synced = new Set<string>()

/**
 * Once per operation, since the sync engine and the sync status both report the same acknowledgement; catalogue reads
 * and prices depend only on their inputs, so no sync refreshes them.
 */
export function invalidateSyncedQueries(queryClient: QueryClient, operations: readonly Pick<LocalOperation, 'id' | 'kind' | 'resource'>[]) {
  const fresh = operations.filter(({ id }) => !synced.has(id))
  if (!fresh.length) return Promise.resolve()
  for (const { id } of fresh) synced.add(id)
  for (const id of synced) if (synced.size > MAX_LOCAL_OPERATIONS) synced.delete(id)
  const families = new Set<string>()
  const exact: unknown[][] = []
  for (const { kind, resource } of fresh) {
    const scopes: readonly ProductScope[] =
      kind in operationScopes ? operationScopes[kind as keyof typeof operationScopes] : (Object.keys(queryFamilies) as ProductScope[])
    for (const scope of scopes) for (const key of queryFamilies[scope]) families.add(key)
    if (resource.startsWith('battle:')) exact.push(battleKey(resource.slice(7)), reportKey(resource.slice(7)))
    if (resource.startsWith('query:')) exact.push(JSON.parse(resource.slice(6)) as unknown[])
  }
  const inFamily = inFamilies(families)
  return queryClient.invalidateQueries(
    { predicate: (query) => inFamily(query) || exact.some((key) => partialMatchKey(query.queryKey, key)) },
    { cancelRefetch: false },
  )
}

/**
 * The write's realtime signal usually arrives first and has already refetched past it, so its own refresh joins a
 * running refetch.
 */
export const AFTER_WRITE = { cancelRefetch: false } as const

export const productFamilies = (scope?: string): readonly string[] =>
  scope && scope in queryFamilies ? queryFamilies[scope as ProductScope] : Object.values(queryFamilies).flat()

/** By live signals, or their fallback refresh while there is no connection. */
export const isSignalled = inFamilies(
  new Set<string>([...Object.values(queryFamilies).flat(), ...Object.values(publicQueryFamilies).flat()]),
)

/** The player's own lists and battles, and an order that moves with opens and copies, unsignalled. */
const rereadOnReturn = new Set<string>([
  'battles',
  'home-rosters',
  'roster-access',
  'roster-bootstrap',
  'saved-roster-page',
  'saved-roster-summaries',
  'shared-roster',
  'trending-rosters',
])

/**
 * Own lists and battles are reread at once instead, to show another device's change before the connection is back, as
 * is a query that failed or was already due, which no later signal would name.
 */
export const waitsForSignals = (query: Pick<Query, 'queryKey' | 'state'>) =>
  isSignalled(query) && !inFamilies(rereadOnReturn)(query) && !query.state.isInvalidated && query.state.status !== 'error'

export const publicProductFamilies = (scope?: string): readonly string[] =>
  scope && scope in publicQueryFamilies
    ? publicQueryFamilies[scope as keyof typeof publicQueryFamilies]
    : Object.values(publicQueryFamilies).flat()

/**
 * One write moves several scopes whose families overlap, so refreshing each apart would refetch a query once per scope,
 * each request cancelling the one before.
 */
export function batchedInvalidation(queryClient: QueryClient) {
  let batch: { families: Set<string>; flushed: Promise<void> } | null = null
  return (families: readonly string[]) => {
    if (!batch) {
      const next = { families: new Set<string>(), flushed: Promise.resolve() }
      next.flushed = Promise.resolve().then(() => {
        batch = null
        return queryClient.invalidateQueries({ predicate: inFamilies(next.families) })
      })
      batch = next
    }
    for (const family of families) batch.families.add(family)
    return batch.flushed
  }
}

/**
 * For a connection that cannot tell what changed before it arrived; one pass, since several families sit in both the
 * account and the public lists.
 */
export function invalidateEveryProductQuery(queryClient: QueryClient, signedIn: boolean) {
  const keys = new Set<string>([...Object.values(publicQueryFamilies).flat(), ...(signedIn ? Object.values(queryFamilies).flat() : [])])
  return queryClient.invalidateQueries({ predicate: inFamilies(keys) })
}

export function invalidateAdminProductQueries(queryClient: QueryClient, scope?: string) {
  if (scope !== undefined && scope !== 'admin-users') return Promise.resolve()
  return queryClient.invalidateQueries({ queryKey: adminKey() })
}

/**
 * At once, then at most once per window for a scope, as every command in any public battle moves the public battles
 * signal.
 */
export function coalescedBy(windowMs: number, run: (scope?: string) => void) {
  const windows = new Map<string, { opening: boolean; pending: boolean; timer: ReturnType<typeof setTimeout> }>()
  const open = (key: string, scope?: string) => {
    run(scope)
    const entry = {
      // A reconnect replays what it missed in one task, before any refetch starts, so the first run covers it all.
      opening: true,
      pending: false,
      timer: setTimeout(() => {
        windows.delete(key)
        if (entry.pending) open(key, scope)
      }, windowMs),
    }
    windows.set(key, entry)
    queueMicrotask(() => (entry.opening = false))
  }
  const coalesced = (scope?: string) => {
    const key = scope ?? ''
    const held = windows.get(key)
    if (!held) open(key, scope)
    else if (!held.opening) held.pending = true
  }
  coalesced.cancel = () => {
    for (const { timer } of windows.values()) clearTimeout(timer)
    windows.clear()
  }
  /** The next signal then runs at once. */
  coalesced.flush = () => {
    const waiting = [...windows].filter(([, { pending }]) => pending)
    coalesced.cancel()
    for (const [key] of waiting) run(key || undefined)
  }
  return coalesced
}
