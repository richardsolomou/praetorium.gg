import type { QueryClient } from '@tanstack/react-query'
import { friendshipsQuery, opponentsQuery } from '../../queries'

/** The opponents a player is offered change with their friends. */
export const refreshFriends = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: friendshipsQuery().queryKey }),
    queryClient.invalidateQueries({ queryKey: opponentsQuery().queryKey }),
  ])
