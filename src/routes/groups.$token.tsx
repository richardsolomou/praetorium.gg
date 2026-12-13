import { createFileRoute, notFound } from '@tanstack/react-router'
import { GroupPage } from '../client/features/groups/GroupPage'
import { groupPreview, pageHead, previewImage } from '../client/linkPreview'
import {
  groupQuery,
  groupLeagueQuery,
  groupPastLeaguesQuery,
  groupStandingsQuery,
  deploymentsQuery,
  sealedEventQuery,
} from '../client/queries'
import { GROUP_TABS, type GroupTab } from '../client/features/groups/group'
import { searchText } from '../client/searchParams'
import { parseBattlesSearch, type BattlesSearch } from '../client/features/battles/battleSearch'

/** The most hidden-list games whose details load with the page; the newest come first, and only those in play need them. */
const PRELOADED_GAMES = 5

export const Route = createFileRoute('/groups/$token')({
  // The Battles tab narrows its list the way the battles page does, so it reads the same address.
  validateSearch: (search: Record<string, unknown>): { game?: string; tab?: GroupTab } & Omit<BattlesSearch, 'view'> => {
    const tab = GROUP_TABS.find((candidate) => candidate === search.tab)
    if (tab === 'battles') {
      const { view: _view, ...battles } = parseBattlesSearch(search)
      return { tab, ...battles }
    }
    return { game: searchText(search.game), tab }
  },
  // The games and the table are read with the group, so the page arrives whole rather than filling in and shifting.
  loader: async ({ context, params }) => {
    const [group] = await Promise.all([
      context.queryClient.query({ ...groupQuery(params.token), staleTime: 'static' }),
      context.queryClient.query({ ...groupStandingsQuery(params.token), staleTime: 'static' }).catch(() => null),
      context.queryClient.query({ ...groupLeagueQuery(params.token), staleTime: 'static' }).catch(() => null),
      context.queryClient.query({ ...groupPastLeaguesQuery(params.token), staleTime: 'static' }).catch(() => null),
      context.queryClient.query({ ...deploymentsQuery(), staleTime: 'static' }).catch(() => null),
    ])
    if (!group) throw notFound()
    await Promise.all(
      group.games
        .slice(0, PRELOADED_GAMES)
        .map((game) => context.queryClient.query({ ...sealedEventQuery(game.token), staleTime: 'static' }).catch(() => null)),
    )
    return { preview: groupPreview(group), visibility: group.visibility }
  },
  // A group's address is its invite link: anyone holding it sees the group, but only a public one is for search engines.
  head: ({ loaderData, match, params }) => {
    if (!loaderData) return {}
    const { preview, visibility } = loaderData
    const path = `/groups/${params.token}`
    return pageHead(match.context.origin, {
      title: preview.title,
      description: preview.description,
      path,
      image: previewImage(path, preview.title),
      noindex: visibility !== 'public',
    })
  },
  component: GroupRoute,
})

function GroupRoute() {
  const { game, tab, ...battles } = Route.useSearch()
  return <GroupPage token={Route.useParams().token} game={game} tab={tab} battles={battles} />
}
