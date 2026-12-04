import { createFileRoute } from '@tanstack/react-router'
import { app } from '../../server/app'
import { authPostRequest } from '../../server/authPostRequest'

/** better-auth owns everything under here. */
export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: ({ request }) => app().auth.handler(request),
      POST: async ({ request }) => {
        const bounded = await authPostRequest(request)
        return bounded ? app().auth.handler(bounded) : new Response('Payload too large', { status: 413 })
      },
    },
  },
})
