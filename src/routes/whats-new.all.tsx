import { createFileRoute, redirect } from '@tanstack/react-router'

/** The log's address while it had a page of its own. A move within the app carries the release a link names itself. */
export const Route = createFileRoute('/whats-new/all')({
  beforeLoad: ({ location }) => {
    throw redirect({ to: '/whats-new', hash: location.hash || undefined, replace: true })
  },
})
