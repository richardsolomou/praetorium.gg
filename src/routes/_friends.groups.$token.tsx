import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { GroupPage } from '../client/features/groups/GroupPage'
import { groupPreview, pageHead, sharedPage } from '../client/linkPreview'
import {
  groupBattlesQuery,
  groupQuery,
  groupLeagueQuery,
  groupPastLeaguesQuery,
  groupStandingsQuery,
  deploymentsQuery,
  sealedEventQuery,
} from '../client/queries'
import { GROUP_TABS, type GroupTab } from '../client/features/groups/group'
import { searchText } from '../client/searchParams'

/** Newest come first, and only those in play need their details. */
const PRELOADED_GAMES = 5

export const Route = createFileRoute('/_friends/groups/$token')({
  validateSearch: (search: Record<string, unknown>): { game?: string; tab?: GroupTab } => ({
    game: searchText(search.game),
    // Links to the tabs a group once had open on its history, which holds what they did.
    tab: GROUP_TABS.find((candidate) => candidate === search.tab),
  }),
  // Read with the group, so the page arrives whole rather than filling in and shifting.
  loader: async ({ context, params, location }) => {
    const [group, , league] = await Promise.all([
      context.queryClient.query({ ...groupQuery(params.token), staleTime: 'static' }),
      context.queryClient.query({ ...groupStandingsQuery(params.token), staleTime: 'static' }).catch(() => null),
      context.queryClient.query({ ...groupLeagueQuery(params.token), staleTime: 'static' }).catch(() => null),
      context.queryClient.query({ ...groupPastLeaguesQuery(params.token), staleTime: 'static' }).catch(() => null),
      context.queryClient.infiniteQuery({ ...groupBattlesQuery(params.token), staleTime: 'static' }).catch(() => null),
      context.queryClient.query({ ...deploymentsQuery(), staleTime: 'static' }).catch(() => null),
    ])
    if (!group) throw notFound()
    // The group's link was replaced, and its old address still leads its members here.
    if (group.token !== params.token)
      throw redirect({ to: '/groups/$token', params: { token: group.token }, search: location.search, hash: location.hash, replace: true })
    await Promise.all(
      // A list elimination league names every list on its page, each read from the game it was sealed in.
      [...group.games.slice(0, PRELOADED_GAMES), ...(league?.elimination?.games ?? [])].map((game) =>
        context.queryClient.query({ ...sealedEventQuery(game.token), staleTime: 'static' }).catch(() => null),
      ),
    )
    return { preview: groupPreview(group), visibility: group.visibility }
  },
  // Anyone holding the invite link sees the group, but only a public one is for search engines.
  head: ({ loaderData, match, params }) => {
    if (!loaderData) return {}
    const { preview, visibility } = loaderData
    const path = `/groups/${params.token}`
    return pageHead(match.context.origin, {
      ...sharedPage(preview, path),
      noindex: visibility !== 'public',
    })
  },
  component: GroupRoute,
})

function GroupRoute() {
  const { game, tab } = Route.useSearch()
  return <GroupPage token={Route.useParams().token} game={game} tab={tab} />
}
