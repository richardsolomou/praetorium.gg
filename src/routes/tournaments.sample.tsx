import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/tournaments/sample')({
  beforeLoad: () => {
    throw redirect({ to: '/friends', replace: true })
  },
})
