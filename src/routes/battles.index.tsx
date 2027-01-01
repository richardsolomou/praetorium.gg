import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { BattlesOverview } from '../client/features/battles/BattlesOverview'
import { BattlesPage } from '../client/features/battles/BattlesPage'
import { battleFilterOf, opensOverview, parseBattlesSearch } from '../client/features/battles/battleSearch'
import {
  battlesFrom,
  battlesQuery,
  deploymentsQuery,
  friendBattlesQuery,
  homeRostersQuery,
  meQuery,
  myDraftsQuery,
  publicBattlesQuery,
} from '../client/queries'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/battles/')({
  validateSearch: parseBattlesSearch,
  // Keyed by the tab alone, so a filter change refetches in place instead of blocking navigation.
  loaderDeps: ({ search }) => ({ view: search.view }),
  loader: async ({ context, location }) => {
    const me = await context.queryClient.query({ ...meQuery(), staleTime: 'static' })
    const parsed = parseBattlesSearch(location.search)
    const { view: asked, order, ...search } = parsed
    const overview = Boolean(me) && opensOverview(parsed)
    const view = me ? (asked ?? 'mine') : 'public'
    const filter = battleFilterOf(search)
    const query =
      view === 'mine'
        ? battlesQuery(filter, order)
        : view === 'friends'
          ? friendBattlesQuery(filter, order)
          : publicBattlesQuery(filter, order)
    await Promise.all([
      context.queryClient.infiniteQuery({ ...query, staleTime: 'static' }),
      context.queryClient.query({ ...deploymentsQuery(), staleTime: 'static' }).catch(() => null),
      ...(view === 'mine' ? [context.queryClient.query({ ...myDraftsQuery(), staleTime: 'static' }).catch(() => null)] : []),
      ...(overview
        ? [friendBattlesQuery(), publicBattlesQuery()].map((feed) =>
            context.queryClient.infiniteQuery({ ...feed, staleTime: 'static' }).catch(() => null),
          )
        : []),
    ])
    // A player with no battle yet is asked for a roster if they have none.
    if (view === 'mine' && !battlesFrom(context.queryClient.getQueryData(query.queryKey)).length)
      await context.queryClient.query({ ...homeRostersQuery(), staleTime: 'static' }).catch(() => null)
  },
  head: ({ match }) => sitePageHead(match.context.origin, '/battles'),
  component: BattlesRoute,
})

function BattlesRoute() {
  const asked = Route.useSearch()
  const { data: me } = useQuery(meQuery())
  if (me && opensOverview(asked)) return <BattlesOverview />
  const { view, order, ...search } = asked
  return <BattlesPage view={view ?? 'mine'} search={search} order={order} />
}
