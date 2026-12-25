import { createFileRoute } from '@tanstack/react-router'
import { battleInvitePreview } from '../../../client/linkPreview'
import { app } from '../../../server/app'
import { previewResponse } from '../../../server/previewResponse'
import { battleInviteSchema } from '../../../contracts/schemas'

export const Route = createFileRoute('/api/previews/battles/join/$invite')({
  server: {
    handlers: {
      GET: ({ params }) =>
        previewResponse(async () => {
          if (!battleInviteSchema.safeParse(params).success) return null
          // No viewer, as the join page shows this before anyone signs in.
          const invitation = await app().service.battleInvitation(params.invite, null)
          return invitation ? { card: battleInvitePreview(invitation).card, maxAge: 0 } : null
        }),
    },
  },
})
