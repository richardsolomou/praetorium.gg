import { createFileRoute } from '@tanstack/react-router'
import { playerPreview } from '../../../client/linkPreview'
import { previewResponse } from '../../../server/previewResponse'
import { signedOutPlayer } from '../../../server/previewPlayer'
import { userSchema } from '../../../contracts/schemas'

export const Route = createFileRoute('/api/previews/users/$userId')({
  server: {
    handlers: {
      GET: ({ params }) =>
        previewResponse(async () => {
          if (!userSchema.safeParse(params).success) return null
          const player = await signedOutPlayer(params.userId)
          return player ? { card: playerPreview(...player).card, maxAge: 0 } : null
        }),
    },
  },
})
