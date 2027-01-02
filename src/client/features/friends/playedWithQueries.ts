import type { QueryClient } from '@tanstack/react-query'
import { chunks } from '../../../core/collections'
import { byLatestGame, HOME_GROUPS_SHOWN } from '../../../core/group'
import { battlesQuery, friendshipsQuery, groupsQuery, homeGroupsQuery, meQuery, playerProfileQuery } from '../../queries'

export const battlesWithQuery = (userId: string) => battlesQuery({ player: { in: [userId], out: [] } })

/** Read with the page, so the list arrives whole; each part missing only leaves its own rows out. */
export async function loadPlayedWith(queryClient: QueryClient) {
  const me = await queryClient.query({ ...meQuery(), staleTime: 'static' })
  if (!me) return
  const [groups] = await Promise.all([
    queryClient.query({ ...groupsQuery(), staleTime: 'static' }).catch(() => []),
    queryClient.query({ ...friendshipsQuery(), staleTime: 'static' }).catch(() => null),
    queryClient.query({ ...playerProfileQuery(me.id), staleTime: 'static' }).catch(() => null),
    queryClient.infiniteQuery({ ...battlesQuery(), staleTime: 'static' }).catch(() => null),
  ])
  const accepted = groups
    .filter((group) => group.ownMember?.status === 'accepted')
    .toSorted(byLatestGame)
    .map((group) => group.token)
  await Promise.all(
    chunks(accepted, HOME_GROUPS_SHOWN).map((tokens) =>
      queryClient.query({ ...homeGroupsQuery(tokens), staleTime: 'static' }).catch(() => null),
    ),
  )
}
