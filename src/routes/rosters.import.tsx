import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/rosters/import')({
  beforeLoad: () => {
    throw redirect({ to: '/rosters', replace: true })
  },
})
