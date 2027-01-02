import { createFileRoute } from '@tanstack/react-router'
import { FriendsPage } from '../client/features/friends/FriendsPage'
import { loadPlayedWith } from '../client/features/friends/playedWithQueries'
import { activeFriendInviteQuery, friendshipsQuery, meQuery } from '../client/queries'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/friends')({
  loader: ({ context }) =>
    Promise.all([
      loadPlayedWith(context.queryClient),
      context.queryClient.query({ ...meQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...friendshipsQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...activeFriendInviteQuery(), staleTime: 'static' }),
    ]),
  head: ({ match }) => sitePageHead(match.context.origin, '/friends'),
  component: FriendsPage,
})
