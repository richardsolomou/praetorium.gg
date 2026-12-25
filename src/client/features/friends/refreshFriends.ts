import type { QueryClient } from '@tanstack/react-query'
import { friendshipsQuery, opponentsQuery } from '../../queries'

/** Reads the player's friends again, and the opponents they are offered with them. */
export const refreshFriends = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: friendshipsQuery().queryKey }),
    queryClient.invalidateQueries({ queryKey: opponentsQuery().queryKey }),
  ])
