import { createFileRoute } from '@tanstack/react-router'
import { BattlesPage } from '../client/features/battles/BattlesPage'
import { battleFilterOf, parseBattlesSearch } from '../client/features/battles/battleSearch'
import {
  battlesFrom,
  battlesQuery,
  deploymentsQuery,
  friendBattlesQuery,
  homeRostersQuery,
  meQuery,
  publicBattlesQuery,
} from '../client/queries'
import { sitePageHead } from '../client/linkPreview'

export const Route = createFileRoute('/battles/')({
  validateSearch: parseBattlesSearch,
  // Keyed by the tab alone, so a filter change refetches in place instead of blocking navigation.
  loaderDeps: ({ search }) => ({ view: search.view }),
  loader: async ({ context, location }) => {
    const me = await context.queryClient.query({ ...meQuery(), staleTime: 'static' })
    const { view: asked, order, ...search } = parseBattlesSearch(location.search)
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
    ])
    // A player with no battle yet is shown others' games, and asked for a roster if they have none.
    if (view === 'mine' && !battlesFrom(context.queryClient.getQueryData(query.queryKey)).length)
      await Promise.all([
        context.queryClient.query({ ...homeRostersQuery(), staleTime: 'static' }).catch(() => null),
        context.queryClient.infiniteQuery({ ...publicBattlesQuery(), staleTime: 'static' }).catch(() => null),
      ])
  },
  head: ({ match }) => sitePageHead(match.context.origin, '/battles'),
  component: BattlesRoute,
})

function BattlesRoute() {
  const { view, order, ...search } = Route.useSearch()
  return <BattlesPage view={view ?? 'mine'} search={search} order={order} />
}
