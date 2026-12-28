import { createFileRoute } from '@tanstack/react-router'
import { FriendsPage } from '../client/features/friends/FriendsPage'
import { activeFriendInviteQuery, friendshipsQuery, meQuery } from '../client/queries'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/_friends/friends')({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.query({ ...meQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...friendshipsQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...activeFriendInviteQuery(), staleTime: 'static' }),
    ]),
  head: ({ match }) => sitePageHead(match.context.origin, '/friends'),
  component: FriendsPage,
})
