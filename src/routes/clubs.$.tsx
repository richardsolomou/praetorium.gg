import { createFileRoute, redirect } from '@tanstack/react-router'

/** Clubs became groups, and every old link, invites included, must still open. */
export const Route = createFileRoute('/clubs/$')({
  beforeLoad: ({ params, location }) => {
    throw redirect({ href: `/groups/${params._splat ?? ''}${location.searchStr}`, replace: true })
  },
})
