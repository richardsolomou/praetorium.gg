import { createFileRoute, redirect } from '@tanstack/react-router'

/** The log's address while it had a page of its own. A browser keeps the release a link names across the redirect. */
export const Route = createFileRoute('/whats-new/all')({
  beforeLoad: () => {
    throw redirect({ to: '/whats-new', replace: true })
  },
})
