import { createFileRoute, redirect } from '@tanstack/react-router'
import { FriendPage } from '../client/features/friends/FriendPage'
import { battlesWithQuery } from '../client/features/friends/playedWithQueries'
import { sitePageHead } from '../client/linkPreview'
import { deploymentsQuery, friendshipsQuery, meQuery, playerProfileQuery } from '../client/queries'

export const Route = createFileRoute('/friends_/$userId')({
  loader: async ({ context: { queryClient }, params }) => {
    const me = await queryClient.query({ ...meQuery(), staleTime: 'static' })
    if (!me) return
    const { friends } = await queryClient.query({ ...friendshipsQuery(), staleTime: 'static' })
    // Someone who is no longer a friend still has a profile.
    if (!friends.some((friend) => friend.id === params.userId)) throw redirect({ to: '/users/$userId', params })
    await Promise.all([
      queryClient.query({ ...playerProfileQuery(me.id), staleTime: 'static' }).catch(() => null),
      queryClient.infiniteQuery({ ...battlesWithQuery(params.userId), staleTime: 'static' }).catch(() => null),
      queryClient.query({ ...deploymentsQuery(), staleTime: 'static' }).catch(() => null),
    ])
  },
  head: ({ match }) => sitePageHead(match.context.origin, '/friends'),
  component: FriendRoute,
})

function FriendRoute() {
  const { userId } = Route.useParams()
  // Keyed, so each opens at its top with nothing left from the last one.
  return <FriendPage key={userId} userId={userId} />
}
