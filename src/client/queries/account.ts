import { captureAppSnapshot, reconcileAppAccount } from '../offline/appSnapshot'
import { clearSavedApp, writeAppSnapshot } from '../offline/appStorage'
import { infiniteQueryOptions, keepPreviousData, queryOptions, type QueryClient } from '@tanstack/react-query'
import { LEADERBOARD_CHECKS_PAGE_SIZE, type AdminUsersRequest } from '../../admin'
import type { BattlesCursor } from '../../contracts/battles'
import type { AdminCollectionPhotosCursor } from '../../contracts/collection'
import {
  abilityReminders,
  accountMethods,
  battleChoices,
  activeFriendInvite,
  calendarFeedToken,
  adminLeaderboardChecks,
  adminLeaderboardExclusions,
  adminPlayerBattles,
  adminUserConnections,
  adminUserSessions,
  adminUsers,
  friendInvite,
  githubSponsorship,
  kofiSupport,
  mcpConnections,
  heldCollectionPhotos,
  adminCollectionPhotos,
  me,
  notificationSettings,
  notices,
  onboardingProgress,
  listFilterPreferences,
  playerDefaults,
  signInOptions,
  userProfile,
  collectionProfile,
  rosterTags,
} from '../functions'
import { requirePage, SSR_STALE_TIME } from './shared'
import { withTimeout } from '../abortSignals'
import {
  abilityRemindersKey,
  adminKey,
  battleChoicesKey,
  collectionProfileKey,
  friendInviteKey,
  meKey,
  notificationSettingsKey,
  noticesKey,
  onboardingKey,
  listFilterPreferencesKey,
  playerDefaultsKey,
  rosterTagsKey,
  userProfileKey,
} from './queryKeys'

export const meQuery = () =>
  queryOptions({
    queryKey: meKey(),
    queryFn: async ({ client, signal }) => {
      const user = await me({
        signal: withTimeout(signal, 15_000),
        fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
      })
      signal.throwIfAborted()
      if (typeof window !== 'undefined' && reconcileAppAccount(client, user)) {
        client.setQueryData(meKey(), user)
        await clearSavedApp().catch(() => {})
        await writeAppSnapshot(captureAppSnapshot(client)).catch(() => {})
      }
      return user
    },
    staleTime: SSR_STALE_TIME,
  })
export const notificationSettingsQuery = () =>
  queryOptions({ queryKey: notificationSettingsKey(), queryFn: () => notificationSettings(), staleTime: SSR_STALE_TIME })
/** The signed-in player's notices, which the notifications signal refreshes on every device. */
export const noticesQuery = () => queryOptions({ queryKey: noticesKey(), queryFn: () => notices(), staleTime: SSR_STALE_TIME })
export const listFilterPreferencesQuery = () =>
  queryOptions({ queryKey: listFilterPreferencesKey(), queryFn: () => listFilterPreferences(), staleTime: SSR_STALE_TIME })

/** The player's roster tags: the names each list carries. */
export const rosterTagsQuery = () => queryOptions({ queryKey: rosterTagsKey(), queryFn: () => rosterTags(), staleTime: SSR_STALE_TIME })
export const playerDefaultsQuery = () =>
  queryOptions({ queryKey: playerDefaultsKey(), queryFn: () => playerDefaults(), staleTime: SSR_STALE_TIME })
/** The player's ability alerts, which every roster they build and field applies. */
export const abilityRemindersQuery = () =>
  queryOptions({ queryKey: abilityRemindersKey(), queryFn: () => abilityReminders(), staleTime: SSR_STALE_TIME })
export const battleChoicesQuery = (scope: string) =>
  queryOptions({
    queryKey: battleChoicesKey(scope),
    queryFn: () => battleChoices({ data: { scope } }),
    staleTime: SSR_STALE_TIME,
    // The order of the picks' keys says which is newer, and shared structure keeps the old order of equal picks.
    structuralSharing: false,
  })
export const mcpConnectionsQuery = () => queryOptions({ queryKey: ['mcp-connections'], queryFn: () => mcpConnections() })
export const onboardingQuery = () =>
  queryOptions({ queryKey: onboardingKey(), queryFn: () => onboardingProgress(), staleTime: SSR_STALE_TIME })
export const activeFriendInviteQuery = () =>
  queryOptions({ queryKey: friendInviteKey('active'), queryFn: () => activeFriendInvite(), staleTime: SSR_STALE_TIME })
export const friendInviteQuery = (token: string) =>
  queryOptions({
    queryKey: friendInviteKey(token),
    queryFn: () => friendInvite({ data: { token } }),
    staleTime: SSR_STALE_TIME,
  })
export const accountMethodsQuery = () =>
  queryOptions({ queryKey: ['account-methods'], queryFn: () => accountMethods(), staleTime: SSR_STALE_TIME })
export const calendarFeedQuery = () =>
  queryOptions({ queryKey: ['calendar-feed'], queryFn: () => calendarFeedToken(), staleTime: SSR_STALE_TIME })
export const githubSponsorshipQuery = () =>
  queryOptions({ queryKey: ['github-sponsorship'], queryFn: () => githubSponsorship(), staleTime: SSR_STALE_TIME })
export const kofiSupportQuery = () => queryOptions({ queryKey: ['kofi-support'], queryFn: () => kofiSupport(), staleTime: SSR_STALE_TIME })
/**
 * Re-reads administration after a change. A fetch already in flight for a query with no data yet would
 * otherwise be reused, and it started before the change it is meant to show.
 */
export async function refreshAdminQueries(queryClient: QueryClient) {
  await queryClient.cancelQueries({ queryKey: adminKey() })
  await queryClient.invalidateQueries({ queryKey: adminKey() })
}
export const adminUsersQuery = (request: AdminUsersRequest) =>
  queryOptions({
    queryKey: [...adminKey(), 'users', request],
    queryFn: () => adminUsers({ data: request }),
    placeholderData: keepPreviousData,
    staleTime: SSR_STALE_TIME,
  })
export const adminUserSessionsQuery = (userId: string) =>
  queryOptions({ queryKey: [...adminKey(), 'sessions', userId], queryFn: () => adminUserSessions({ data: { userId } }) })
export const adminUserConnectionsQuery = (userId: string) =>
  queryOptions({ queryKey: [...adminKey(), 'connections', userId], queryFn: () => adminUserConnections({ data: { userId } }) })
export const adminPlayerBattlesQuery = (userId: string) =>
  infiniteQueryOptions({
    queryKey: [...adminKey(), 'player-battles', userId],
    queryFn: ({ pageParam }) => adminPlayerBattles({ data: { userId, before: pageParam } }).then(requirePage('player battles read')),
    initialPageParam: null as BattlesCursor | null,
    getNextPageParam: (page) => page.nextCursor,
  })
export const adminLeaderboardChecksQuery = () =>
  infiniteQueryOptions({
    queryKey: [...adminKey(), 'leaderboard-checks'],
    queryFn: ({ pageParam }) => adminLeaderboardChecks({ data: { page: pageParam } }).then(requirePage('leaderboard check read')),
    initialPageParam: 0,
    getNextPageParam: (page, _pages, at) => ((at + 1) * LEADERBOARD_CHECKS_PAGE_SIZE < page.total ? at + 1 : undefined),
  })
export const adminLeaderboardExclusionsQuery = () =>
  queryOptions({ queryKey: [...adminKey(), 'leaderboard-exclusions'], queryFn: () => adminLeaderboardExclusions() })
export const heldCollectionPhotosQuery = () =>
  queryOptions({ queryKey: [...adminKey(), 'held-photos'], queryFn: () => heldCollectionPhotos() })
export const adminCollectionPhotosQuery = () =>
  infiniteQueryOptions({
    queryKey: [...adminKey(), 'photos'],
    queryFn: ({ pageParam }) => adminCollectionPhotos({ data: { before: pageParam } }).then(requirePage('collection photos read')),
    initialPageParam: null as AdminCollectionPhotosCursor | null,
    getNextPageParam: (page) => page.nextCursor,
  })

export const userProfileQuery = (userId: string) =>
  queryOptions({
    queryKey: userProfileKey(userId),
    queryFn: () => userProfile({ data: { userId } }),
    staleTime: SSR_STALE_TIME,
  })

export const signInOptionsQuery = () => queryOptions({ queryKey: ['sign-in-options'], queryFn: () => signInOptions(), staleTime: Infinity })

/** Reads whether the server verifies this app now, never from a cached or pending answer: it picks the shell's sign-in route. */
export const verifiedNativeReader = (queryClient: QueryClient) => () =>
  // The player is waiting on the tap, so a failed read answers at once and they retry.
  queryClient.query({ ...signInOptionsQuery(), staleTime: 0, retry: false }).then((options) => options.verifiedNative)

export const collectionProfileQuery = (userId: string) =>
  queryOptions({ queryKey: collectionProfileKey(userId), queryFn: () => collectionProfile({ data: { userId } }) })
