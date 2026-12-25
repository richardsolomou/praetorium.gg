import type { QueryClient } from '@tanstack/react-query'
import { battlesQuery, meQuery, userProfileKey } from '../../queries'
import { refreshFriends } from '../friends/refreshFriends'

export async function refreshProfileQueries(queryClient: QueryClient) {
  await queryClient.invalidateQueries({ queryKey: meQuery().queryKey })
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: battlesQuery().queryKey }),
    refreshFriends(queryClient),
    queryClient.invalidateQueries({ queryKey: userProfileKey() }),
  ])
}
