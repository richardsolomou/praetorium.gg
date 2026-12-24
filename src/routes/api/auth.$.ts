import { createFileRoute } from '@tanstack/react-router'
import { app } from '../../server/app'
import { answerAuthPost } from '../../server/authPostRequest'
import { nativeSignInCapture } from '../../server/nativeSignInProgress'

/** better-auth owns everything under here. */
export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: ({ request }) => app().auth.handler(request),
      POST: ({ request }) =>
        answerAuthPost(
          request,
          (bounded) => app().auth.handler(bounded),
          (event) => nativeSignInCapture(app().telemetry.posthog)(event),
        ),
    },
  },
})
