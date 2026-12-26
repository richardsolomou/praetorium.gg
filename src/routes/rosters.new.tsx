import { createFileRoute } from '@tanstack/react-router'
import { PageLoading } from '../client/components/PageState'
import { NewRosterPage } from '../client/features/rosters/NewRosterPage'
import { newRosterSearch } from '../client/features/rosters/rosterStart'
import { pageHead } from '../client/linkPreview'
import { factionIndexQuery, favouriteFactionsQuery, meQuery } from '../client/queries'

export const Route = createFileRoute('/rosters/new')({
  pendingComponent: PageLoading,
  validateSearch: newRosterSearch,
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.query({ ...meQuery(), staleTime: 'static' }),
      context.queryClient.query({ ...factionIndexQuery(), staleTime: 'static' }),
      // Favourites lead the list, so arriving after it is drawn would push the factions down under a press.
      context.queryClient.query({ ...favouriteFactionsQuery(), staleTime: 'static' }).catch(() => []),
    ])
  },
  head: ({ match }) =>
    pageHead(match.context.origin, {
      title: 'New roster',
      description: 'Choose a faction and start building an army.',
      path: '/rosters/new',
      noindex: true,
    }),
  component: NewRosterRoute,
})

function NewRosterRoute() {
  const { limit, reference } = Route.useSearch()
  return <NewRosterPage limit={limit} reference={reference} />
}
