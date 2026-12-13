import { createFileRoute } from '@tanstack/react-router'
import { LeaderboardPage } from '../client/features/leaderboard/LeaderboardPage'
import { sitePageHead } from '../client/linkPreview'
import { standingsQuery } from '../client/queries'
import { searchText } from '../client/searchParams'

export const Route = createFileRoute('/leaderboard')({
  validateSearch: (search: Record<string, unknown>) => ({
    faction: searchText(search.faction),
  }),
  loader: ({ context }) => context.queryClient.query({ ...standingsQuery(), staleTime: 'static' }),
  head: ({ match }) => sitePageHead(match.context.origin, '/leaderboard'),
  component: LeaderboardRoute,
})

function LeaderboardRoute() {
  return <LeaderboardPage faction={Route.useSearch().faction} />
}
