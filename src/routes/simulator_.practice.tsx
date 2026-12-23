import { createFileRoute } from '@tanstack/react-router'
import { PracticePage } from '../client/features/practice/PracticePage'
import { sitePageHead } from '../client/linkPreview'
import { factionIndexQuery } from '../client/queries'
import { searchText } from '../client/searchParams'

export const Route = createFileRoute('/simulator_/practice')({
  /** `roster` is the roster practised with, by the simulator's key for it. */
  validateSearch: (search: Record<string, unknown>): { roster?: string } => {
    const roster = searchText(search.roster)
    return roster ? { roster } : {}
  },
  loader: ({ context }) => context.queryClient.query({ ...factionIndexQuery(), staleTime: 'static' }),
  head: ({ match }) => sitePageHead(match.context.origin, '/simulator/practice'),
  component: () => <PracticePage roster={Route.useSearch().roster} />,
})
