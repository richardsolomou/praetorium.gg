import { createFileRoute, redirect } from '@tanstack/react-router'
import { localRedirectPath } from '../client/localRedirect'
import { SignInPage } from '../client/features/account/SignInPage'
import { signInOptionsQuery } from '../client/queries'
import { signedInDestination } from '../client/features/account/signInGuard'
import { searchFlag, searchText } from '../client/searchParams'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/sign-in')({
  validateSearch: (search: Record<string, unknown>) => {
    const result: { next?: string; error?: string; reset?: boolean; join?: boolean } = {}
    result.next = localRedirectPath(search.next)
    const error = searchText(search.error)
    if (error) result.error = error
    if (searchFlag(search.reset)) result.reset = true
    if (searchFlag(search.join)) result.join = true
    return result
  },
  beforeLoad: async ({ context, location, preload, search }) => {
    if (preload) return
    if (new URLSearchParams(location.searchStr).has('sig')) return
    const destination = await signedInDestination(context.queryClient, search.next)
    if (destination) throw redirect({ href: destination, replace: true })
  },
  loader: ({ context }) => context.queryClient.query({ ...signInOptionsQuery(), staleTime: 'static' }),
  head: ({ match }) => sitePageHead(match.context.origin, '/sign-in'),
  component: SignInRoute,
})

function SignInRoute() {
  return <SignInPage {...Route.useSearch()} />
}
