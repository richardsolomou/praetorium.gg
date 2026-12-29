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
  friendshipsQuery,
  meQuery,
  sealedEventBattlesQuery,
  sealedEventQuery,
} from '../client/queries'
import { GROUP_TABS, type GroupTab } from '../client/features/groups/group'
import { hiddenListGameOpen } from '../core/group'
import { searchText } from '../client/searchParams'

/** Newest come first, and only those in play need their details. */
const PRELOADED_GAMES = 5

export const Route = createFileRoute('/groups/$token')({
  validateSearch: (search: Record<string, unknown>): { game?: string; tab?: GroupTab } => ({
    game: searchText(search.game),
    // Links to the tabs a group once had open on its history, which holds what they did.
    tab: GROUP_TABS.find((candidate) => candidate === search.tab),
  }),
  // Read with the group, so the page arrives whole rather than filling in and shifting.
  loader: async ({ context, params, location }) => {
    const [group, league] = await Promise.all([
      context.queryClient.query({ ...groupQuery(params.token), staleTime: 'static' }),
      context.queryClient.query({ ...groupLeagueQuery(params.token), staleTime: 'static' }).catch(() => null),
      context.queryClient.query({ ...groupStandingsQuery(params.token), staleTime: 'static' }).catch(() => null),
      context.queryClient.query({ ...groupPastLeaguesQuery(params.token), staleTime: 'static' }).catch(() => null),
      context.queryClient.infiniteQuery({ ...groupBattlesQuery(params.token), staleTime: 'static' }).catch(() => null),
      context.queryClient.query({ ...deploymentsQuery(), staleTime: 'static' }).catch(() => null),
    ])
    if (!group) throw notFound()
    // The group's link was replaced, and its old address still leads its members here.
    if (group.token !== params.token)
      throw redirect({ to: '/groups/$token', params: { token: group.token }, search: location.search, hash: location.hash, replace: true })
    const me = await context.queryClient.query({ ...meQuery(), staleTime: 'static' })
    const own = group.members.some((member) => member.userId === me?.id && member.status === 'accepted')
    const games = group.games.slice(0, PRELOADED_GAMES)
    // A last list standing names every list on the page, each read from the game it was sealed in.
    const leagueLists = (league?.elimination?.games ?? (league?.game ? [league.game] : [])).map((game) => game.token)
    await Promise.all([
      ...[...games.map((game) => game.token), ...leagueLists].map((token) =>
        context.queryClient.query({ ...sealedEventQuery(token), staleTime: 'static' }).catch(() => null),
      ),
      // What the page shows of a revealed game, and who could still be added.
      ...games
        .filter((game) => game.revealedAt !== null && hiddenListGameOpen(game, Date.now()))
        .map((game) =>
          context.queryClient.infiniteQuery({ ...sealedEventBattlesQuery(game.token, game.token), staleTime: 'static' }).catch(() => null),
        ),
      own ? context.queryClient.query({ ...friendshipsQuery(), staleTime: 'static' }).catch(() => null) : null,
    ])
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
  const { token } = Route.useParams()
  // Keyed, so each opens at its top with nothing left from the last one.
  return <GroupPage key={token} token={token} game={game} tab={tab} />
}
