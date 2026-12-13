import { createFileRoute, notFound } from '@tanstack/react-router'
import { UserX } from 'lucide-react'
import { FullPageState } from '../client/components/PageState'
import { friendInviteText, pageMeta, previewImage } from '../client/linkPreview'
import { FriendInvitePage } from '../client/features/friends/FriendInvitePage'
import { friendInviteQuery } from '../client/queries'

export const Route = createFileRoute('/invite/$token')({
  loader: async ({ context, params }) => {
    const invite = await context.queryClient.query({ ...friendInviteQuery(params.token), staleTime: 'static' })
    if (!invite) throw notFound()
    return { inviter: invite.inviter.name }
  },
  // The picture is the inviter's player card, which only the server reads their record and rank for.
  head: ({ loaderData, match, params }) => {
    const words = loaderData ? friendInviteText(loaderData.inviter) : null
    return {
      meta: pageMeta(match.context.origin, {
        title: words?.title ?? 'Friend invite',
        description: words?.description ?? 'Accept an invitation to join a friend on Praetorium.',
        ...(words ? { image: previewImage(`/invite/${params.token}`, words.title) } : {}),
        noindex: true,
      }),
    }
  },
  component: () => <FriendInvitePage token={Route.useParams().token} />,
  notFoundComponent: () => (
    <FullPageState
      title="This invite link no longer works"
      explanation="It has been used, or your friend made a new one or cancelled it. Ask them for a new link."
      icon={UserX}
    />
  ),
})
