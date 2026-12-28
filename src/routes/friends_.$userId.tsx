import { createFileRoute, redirect } from '@tanstack/react-router'
import { FriendPage, battlesWithQuery } from '../client/features/friends/FriendPage'
import { loadPlayedWith } from '../client/features/friends/PlayedWith'
import { sitePageHead } from '../client/linkPreview'
import { deploymentsQuery, friendshipsQuery, meQuery } from '../client/queries'

export const Route = createFileRoute('/friends_/$userId')({
  loader: async ({ context: { queryClient }, params }) => {
    if (!(await queryClient.query({ ...meQuery(), staleTime: 'static' }))) return
    const { friends } = await queryClient.query({ ...friendshipsQuery(), staleTime: 'static' })
    // Someone who is no longer a friend still has a profile.
    if (!friends.some((friend) => friend.id === params.userId)) throw redirect({ to: '/users/$userId', params })
    await Promise.all([
      loadPlayedWith(queryClient),
      queryClient.infiniteQuery({ ...battlesWithQuery(params.userId), staleTime: 'static' }).catch(() => null),
      queryClient.query({ ...deploymentsQuery(), staleTime: 'static' }).catch(() => null),
    ])
  },
  head: ({ match }) => sitePageHead(match.context.origin, '/friends'),
  component: FriendRoute,
})

function FriendRoute() {
  return <FriendPage userId={Route.useParams().userId} />
}
