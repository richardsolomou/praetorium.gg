import { createFileRoute, redirect } from '@tanstack/react-router'

/** These ids predate accounts and name none, so they open the people you play. */
export const Route = createFileRoute('/p/$playerId')({
  beforeLoad: () => {
    throw redirect({ to: '/friends', replace: true })
  },
})
