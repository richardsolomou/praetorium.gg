import { createFileRoute, redirect } from '@tanstack/react-router'

/** The installed app opens this address itself, so it has to lead somewhere; notifications open from the bell on every page. */
export const Route = createFileRoute('/notifications')({
  beforeLoad: () => {
    throw redirect({ to: '/', replace: true })
  },
})
