import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { eventAddress } from '../client/functions'
import { searchText } from '../client/searchParams'
import { FIXTURES_HASH } from '../core/groupLeague'

/** Old league and event links, and the ones battles give, open wherever their group plays now. */
export const Route = createFileRoute('/tournaments/$token')({
  validateSearch: (search: Record<string, unknown>): { event?: string } => ({ event: searchText(search.event) }),
  loaderDeps: ({ search }) => ({ event: search.event }),
  loader: async ({ params, deps }) => {
    const address = await eventAddress({ data: { token: params.token, eventToken: deps.event } })
    if (address?.kind === 'hidden-list-game')
      throw redirect({ to: '/groups/$token/games/$game', params: { token: address.groupToken, game: address.token }, replace: true })
    if (address?.kind === 'league')
      throw redirect({ to: '/groups/$token', params: { token: address.groupToken }, hash: FIXTURES_HASH, replace: true })
    if (address?.kind === 'group') throw redirect({ to: '/groups/$token', params: { token: address.groupToken }, replace: true })
    throw notFound()
  },
})
