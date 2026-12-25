import { createFileRoute } from '@tanstack/react-router'
import { app } from '../../server/app'
import { kofiDeliveryEvent, kofiWebhookResponse } from '../../server/kofiSupporters'
import { serverTelemetry } from '../../server/serverTelemetry'

/** Ko-fi's payment webhook, which makes a supporter of the Discord account a payment names. */
export const Route = createFileRoute('/api/kofi')({
  server: {
    handlers: {
      POST: ({ request }) => {
        const token = process.env.KOFI_VERIFICATION_TOKEN?.trim()
        // An instance that takes no Ko-fi payments answers as if the route did not exist.
        if (!token) return new Response(null, { status: 404 })
        return kofiWebhookResponse(request, {
          token,
          record: (supporter) => app().recordKofiSupporter(supporter),
          report: (delivery) => serverTelemetry().posthog.capture(kofiDeliveryEvent(delivery)),
        })
      },
    },
  },
})
