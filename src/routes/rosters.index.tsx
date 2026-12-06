import { createFileRoute } from '@tanstack/react-router'
import { keptRosterGrouping, keptRosterSort } from '../client/features/rosters/rosterSort'
import {
  GUEST_DRAFT_COOKIE,
  ROSTER_GROUPING_COOKIE,
  ROSTER_NOTICES_COOKIE,
  ROSTER_ROWS_COOKIE,
  ROSTER_SORT_COOKIE,
} from '../contracts/rosterCookies'
import { keptRosterRows } from '../client/features/rosters/rosterCookie'
import { requestCookie } from '../server/requestCookie'
import {
  DISCOVER_FACETS,
  DISCOVERY_FACETS,
  LIBRARY_FACETS,
  ROSTER_VIEWS,
  WINNING_FACETS,
  type RostersSearch,
  UNTAGGED,
} from '../client/features/rosters/rosterSearch'
import { RostersRoute } from '../client/features/rosters/RostersRoute'
import { ROSTER_SEARCH_MAX_LENGTH } from '../core/rosterDiscovery'
import { ROSTER_SORTS } from '../core/rosterSort'
import {
  discoveredRostersQuery,
  discoveredTournamentListsQuery,
  factionIndexQuery,
  gameReferencesQuery,
  meQuery,
  playedArmiesQuery,
  trendingRostersQuery,
  unitsQuery,
  winningListsQuery,
} from '../client/queries'
import { pageHead } from '../client/linkPreview'
import { PageLoading } from '../client/components/PageState'
import { facetSearch, periodSearch, searchText } from '../client/searchParams'
import { rosterStartSearch } from '../client/features/rosters/rosterStart'

function rostersSearch(search: Record<string, unknown>): RostersSearch {
  const q = searchText(search.q, ROSTER_SEARCH_MAX_LENGTH)?.trim()
  const text = q ? { q } : {}
  // `winning` is the tab's former id, which shared links still carry.
  const requested = search.view === 'winning' ? 'tournament-lists' : search.view
  const view = ROSTER_VIEWS.find((known) => known === requested)
  if (view === 'discover')
    return { view, ...text, ...facetSearch(search, DISCOVER_FACETS), ...(search.order === 'trending' ? { order: 'trending' } : {}) }
  if (view === 'tournament-lists') return { view, ...text, ...facetSearch(search, WINNING_FACETS), ...periodSearch(search) }
  if (view) {
    const sort = ROSTER_SORTS.find((known) => known !== 'updated-desc' && known === search.sort)
    return { view, ...text, ...facetSearch(search, DISCOVERY_FACETS), ...periodSearch(search), ...(sort ? { sort } : {}) }
  }
  // Addresses from before tags open a folder, which the library turns into its tag once it reads them, or the lists in no
  // folder, which are the untagged ones.
  const folder = searchText(search.folder, 64)
  const unfiled = search.unfiled === true || search.unfiled === 'true'
  return {
    ...text,
    ...(folder ? { folder } : {}),
    ...facetSearch({ ...(unfiled ? { tag: UNTAGGED } : {}), ...search }, LIBRARY_FACETS),
    ...periodSearch(search),
    ...rosterStartSearch(search),
  }
}

export const Route = createFileRoute('/rosters/')({
  pendingComponent: PageLoading,
  validateSearch: rostersSearch,
  // Keyed by the tab alone, so a filter change keeps the page and its list refetches in place instead of blocking navigation.
  loaderDeps: ({ search }) => ({ view: search.view }),
  loader: async ({ context, location }) => {
    const { view, sort, ...address } = rostersSearch(location.search)
    const me = await context.queryClient.query({ ...meQuery(), staleTime: 'static' })
    if (view) {
      const index = await context.queryClient.query({ ...factionIndexQuery(), staleTime: 'static' })
      const factions = index?.factions ?? []
      const [{ chosenFactionsOf, discoverSources, discoveryFilter, playedFilter, tournamentFilter, trendingFilters }, { unitAddressing }] =
        await Promise.all([import('../client/features/rosters/discoveryFilters'), import('../client/features/rosters/unitAddress')])
      // The address names units by slug; the filters read the IDs of the units the chosen factions offer, as the page does.
      const units = address.unit
        ? await Promise.all(
            chosenFactionsOf(discoveryFilter(address, factions), factions).map((faction) =>
              context.queryClient.query({ ...unitsQuery(faction.id), staleTime: 'static' }),
            ),
          )
        : []
      const search = unitAddressing(units.flat().filter((unit) => !unit.nonMatchedPlay)).read(address)
      if (view === 'discover') {
        const sources = discoverSources(search)
        await Promise.allSettled([
          // Tournament cards name their disposition from these, so they arrive with the lists rather than after them.
          context.queryClient.query({ ...gameReferencesQuery(), staleTime: 'static' }),
          search.order === 'trending' &&
            context.queryClient.infiniteQuery({ ...trendingRostersQuery(trendingFilters(search, factions)), staleTime: 'static' }),
          sources.community &&
            context.queryClient.infiniteQuery({
              ...discoveredRostersQuery(discoveryFilter(search, factions), 'public', 'updated-desc', true),
              staleTime: 'static',
            }),
          sources.played &&
            context.queryClient.infiniteQuery({ ...playedArmiesQuery(playedFilter(search, factions), true), staleTime: 'static' }),
          sources.tournament &&
            context.queryClient.infiniteQuery({
              ...discoveredTournamentListsQuery(tournamentFilter(search, factions)),
              staleTime: 'static',
            }),
        ])
      } else if (view === 'tournament-lists') await context.queryClient.query({ ...winningListsQuery(), staleTime: 'static' })
      else if (view === 'played')
        await context.queryClient.infiniteQuery({ ...playedArmiesQuery(playedFilter(search, factions)), staleTime: 'static' })
      else
        await context.queryClient.infiniteQuery({
          ...discoveredRostersQuery(discoveryFilter(search, factions), me ? view : 'public', sort ?? 'updated-desc'),
          staleTime: 'static',
        })
    }
    return {
      guestDraft: requestCookie(GUEST_DRAFT_COOKIE) === '1',
      sort: keptRosterSort(requestCookie(ROSTER_SORT_COOKIE)),
      grouping: keptRosterGrouping(requestCookie(ROSTER_GROUPING_COOKIE)),
      notices: requestCookie(ROSTER_NOTICES_COOKIE) === '1',
      rows: keptRosterRows(requestCookie(ROSTER_ROWS_COOKIE)),
    }
  },
  head: ({ match }) =>
    pageHead(
      match.context.origin,
      match.search.view === 'discover'
        ? {
            title: 'Discover Warhammer 40,000 army lists',
            description: 'Browse community rosters, armies from finished Praetorium battles, and tournament lists in one place.',
            path: '/rosters?view=discover',
          }
        : match.search.view === 'tournament-lists'
          ? {
              title: 'Warhammer 40,000 tournament lists',
              description:
                'Browse published Warhammer 40,000 tournament lists by placing, event, and faction, and import one as your own roster.',
              path: '/rosters?view=tournament-lists',
            }
          : match.search.view === 'played'
            ? {
                title: 'Played Warhammer 40,000 army lists',
                description:
                  'Browse Warhammer 40,000 armies from finished public battles, filter them by faction, detachment and rules version, and copy one to edit.',
                path: '/rosters?view=played',
              }
            : match.search.view === 'public'
              ? {
                  title: 'Public Warhammer 40,000 army lists',
                  description:
                    'Browse Warhammer 40,000 army lists other players published, filter them by faction, detachment and rules version, and duplicate one to edit.',
                  path: '/rosters?view=public',
                }
              : {
                  title: 'Warhammer 40,000 army builder',
                  description:
                    'Build free Warhammer 40,000 army lists, check points and legality, compare variants, and share, print or export your saved rosters.',
                  path: '/rosters',
                },
    ),
  component: RosterLibraryRoute,
})

function RosterLibraryRoute() {
  const { guestDraft, sort, grouping, notices, rows } = Route.useLoaderData()
  // The router passes on every key in the address, including a recovery reload's, which is dropped once the page renders.
  // Read as a filter, it would draw the page one way on the server and another once dropped, before this part hydrates.
  const search = Route.useSearch({ select: rostersSearch, structuralSharing: true })
  return <RostersRoute search={search} guestDraft={guestDraft} sort={sort} grouping={grouping} notices={notices} rows={rows} />
}
