import { createFileRoute } from '@tanstack/react-router'
import { discordCommandEvent, discordInteractionResponse, discordRulesKey } from '../../server/discordInteractions'
import { serverTelemetry } from '../../server/serverTelemetry'

export const Route = createFileRoute('/api/discord/interactions')({
  server: {
    handlers: {
      POST: ({ request }) => {
        const key = discordRulesKey()
        // An instance with no bot answers as if the route did not exist.
        if (!key) return new Response(null, { status: 404 })
        return discordInteractionResponse(request, {
          key,
          capture: (event) => serverTelemetry().posthog.capture(discordCommandEvent(event)),
        })
      },
    },
  },
})
