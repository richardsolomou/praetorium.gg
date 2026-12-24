import { createFileRoute } from '@tanstack/react-router'
import { friendInvitePreview } from '../../../client/linkPreview'
import { app } from '../../../server/app'
import { previewResponse } from '../../../server/previewResponse'
import { signedOutPlayer } from '../../../server/previewPlayer'
import { friendInviteSchema } from '../../../contracts/schemas'

export const Route = createFileRoute('/api/previews/invite/$token')({
  server: {
    handlers: {
      GET: ({ params }) =>
        previewResponse(async () => {
          if (!friendInviteSchema.safeParse(params).success) return null
          const invite = await app().service.socialService.friendInvite(params.token)
          const player = invite ? await signedOutPlayer(invite.inviter.id) : null
          return player ? { card: friendInvitePreview(...player).card, maxAge: 0 } : null
        }),
    },
  },
})
