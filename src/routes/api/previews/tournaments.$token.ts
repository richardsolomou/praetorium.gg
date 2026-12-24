import { createFileRoute } from '@tanstack/react-router'
import { tournamentPreview } from '../../../client/linkPreview'
import { app } from '../../../server/app'
import { previewResponse } from '../../../server/previewResponse'
import { tokenSchema } from '../../../contracts/schemas'

export const Route = createFileRoute('/api/previews/tournaments/$token')({
  server: {
    handlers: {
      GET: ({ params }) =>
        previewResponse(async () => {
          if (!tokenSchema.safeParse(params).success) return null
          // No viewer, and only a tournament at its own address: anything else the page redirects rather than shows.
          const event = await app().service.sealedEventService.sealedEvent(params.token, null)
          if (event?.kind !== 'tournament' || event.token !== params.token || !event.tournament) return null
          return { card: tournamentPreview(event.tournament, event.entries).card, maxAge: 0 }
        }),
    },
  },
})
