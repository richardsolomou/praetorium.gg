import { createFileRoute, redirect } from '@tanstack/react-router'

/** Groups are rows of the friends list, so a link to the page that once listed them opens that. */
export const Route = createFileRoute('/groups/')({
  beforeLoad: () => {
    throw redirect({ to: '/friends' })
  },
})
