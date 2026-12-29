import { createFileRoute } from '@tanstack/react-router'
import { keptRosterGrouping, keptRosterSort } from '../client/features/rosters/rosterSort'
import {
  GUEST_DRAFT_COOKIE,
  keptGuestDraft,
  ROSTER_GROUPING_COOKIE,
  ROSTER_NOTICES_COOKIE,
  keptRosterNotices,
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
  type RostersSearch,
  UNTAGGED,
} from '../client/features/rosters/rosterSearch'
import { RostersRoute } from '../client/features/rosters/RostersRoute'
import { ROSTER_SEARCH_MAX_LENGTH } from '../core/rosterDiscovery'
import { WINNING_FACETS } from '../core/winningListCounts'
import { ROSTER_SORTS } from '../core/rosterSort'
import {
  battlesQuery,
  onboardingQuery,
  discoveredRostersQuery,
  discoveredTournamentListsQuery,
  factionIndexQuery,
  gameReferencesQuery,
  meQuery,
  playedArmiesQuery,
  savedListsQuery,
  trendingRostersQuery,
  tournamentListsQuery,
  unitsQuery,
} from '../client/queries'
import { referencePageHead, rosterLibraryPreview } from '../client/linkPreview'
import { PageLoading } from '../client/components/PageState'
import { facetSearch, periodSearch, searchFlag, searchText } from '../client/searchParams'
import { rosterStartSearch } from '../client/features/rosters/rosterStart'
import { loadLibrary } from '../client/features/rosters/libraryRouteData'

function rostersSearch(search: Record<string, unknown>): RostersSearch {
  const q = searchText(search.q, ROSTER_SEARCH_MAX_LENGTH)?.trim()
  const text = q ? { q } : {}
  // `winning` is the tab's former id, which shared links still carry.
  const requested = search.view === 'winning' ? 'tournament-lists' : search.view
  const view = ROSTER_VIEWS.find((known) => known === requested)
  if (view === 'discover')
    return { view, ...text, ...facetSearch(search, DISCOVER_FACETS), ...(search.order === 'trending' ? { order: 'trending' } : {}) }
  if (view === 'tournament-lists') return { view, ...text, ...facetSearch(search, WINNING_FACETS), ...periodSearch(search) }
  // Saved lists take no filters, sorts or search.
  if (view === 'saved') return { view }
  if (view) {
    const sort = ROSTER_SORTS.find((known) => known !== 'updated-desc' && known === search.sort)
    return { view, ...text, ...facetSearch(search, DISCOVERY_FACETS), ...periodSearch(search), ...(sort ? { sort } : {}) }
  }
  // Folders are tags now: an old address naming no folder opens the untagged lists, and one naming a folder opens the
  // library.
  const unfiled = searchFlag(search.unfiled)
  return {
    ...text,
    ...facetSearch({ ...(unfiled ? { tag: UNTAGGED } : {}), ...search }, LIBRARY_FACETS),
    ...periodSearch(search),
    ...rosterStartSearch(search),
  }
}

export const Route = createFileRoute('/rosters/')({
  pendingComponent: PageLoading,
  validateSearch: rostersSearch,
  // Keyed by the tab alone, so a filter change refetches in place instead of blocking navigation.
  loaderDeps: ({ search }) => ({ view: search.view }),
  loader: async ({ context, location }) => {
    const { view, sort, ...address } = rostersSearch(location.search)
    const me = await context.queryClient.query({ ...meQuery(), staleTime: 'static' })
    if (view === 'tournament-lists') {
      const index = await context.queryClient.query({ ...factionIndexQuery(), staleTime: 'static' })
      const { withFactionsNamed } = await import('../client/features/rosters/armyAddress')
      await context.queryClient.infiniteQuery({
        ...tournamentListsQuery(withFactionsNamed(address, index?.factions ?? [])),
        staleTime: 'static',
      })
    } else if (view) {
      const index = await context.queryClient.query({ ...factionIndexQuery(), staleTime: 'static' })
      const factions = index?.factions ?? []
      const [
        { chosenFactionsOf, discoverSources, discoveryFilter, playedFilter, tournamentFilter, trendingFilters },
        { unitAddressing },
        { armyAddressing },
      ] = await Promise.all([
        import('../client/features/rosters/discoveryFilters'),
        import('../client/features/rosters/unitAddress'),
        import('../client/features/rosters/armyAddress'),
      ])
      // The address names units and Detachments by slug, and the filters read IDs, a unit's among what the chosen factions offer.
      const units = address.unit
        ? await Promise.all(
            chosenFactionsOf(discoveryFilter(address, factions), factions).map((faction) =>
              context.queryClient.query({ ...unitsQuery(faction.id), staleTime: 'static' }),
            ),
          )
        : []
      const search = armyAddressing(factions).read(unitAddressing(units.flat().filter((unit) => !unit.nonMatchedPlay)).read(address))
      if (view === 'discover') {
        const sources = discoverSources(search)
        await Promise.allSettled([
          // Tournament cards name their disposition from these, so they arrive with the lists.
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
      } else if (view === 'saved') {
        if (me) await context.queryClient.infiniteQuery({ ...savedListsQuery(), staleTime: 'static' })
      } else if (view === 'played')
        await context.queryClient.infiniteQuery({ ...playedArmiesQuery(playedFilter(search, factions)), staleTime: 'static' })
      else
        await context.queryClient.infiniteQuery({
          ...discoveredRostersQuery(discoveryFilter(search, factions), me ? view : 'public', sort ?? 'updated-desc'),
          staleTime: 'static',
        })
    }
    const keptSort = keptRosterSort(requestCookie(ROSTER_SORT_COOKIE))
    // The battle bar stands over the page, so it comes with it rather than pushing the lists down; the page opens without it.
    const [sent] = await Promise.all([
      !view && me ? loadLibrary(context.queryClient, keptSort) : false,
      me && context.queryClient.infiniteQuery({ ...battlesQuery(), staleTime: 'static' }).catch(() => null),
      me && context.queryClient.query({ ...onboardingQuery(), staleTime: 'static' }).catch(() => null),
    ])
    return {
      sent,
      guestDraft: keptGuestDraft(requestCookie(GUEST_DRAFT_COOKIE)),
      sort: keptSort,
      grouping: keptRosterGrouping(requestCookie(ROSTER_GROUPING_COOKIE)),
      notices: keptRosterNotices(requestCookie(ROSTER_NOTICES_COOKIE)),
      rows: keptRosterRows(requestCookie(ROSTER_ROWS_COOKIE)),
    }
  },
  head: ({ match }) => {
    const preview = rosterLibraryPreview(match.search.view)
    const path = preview.view ? `/rosters?view=${preview.view}` : '/rosters'
    // The card's address keeps the view in its path, as the pages preview route reads no query.
    return referencePageHead(match.context.origin, preview, { path }, preview.view ? `/rosters/${preview.view}` : '/rosters')
  },
  component: RosterLibraryRoute,
})

function RosterLibraryRoute() {
  const { sent, guestDraft, sort, grouping, notices, rows } = Route.useLoaderData()
  // The router passes on every key, including a recovery reload's, which read as a filter would draw the page one way
  // on the server and another once dropped.
  const search = Route.useSearch({ select: rostersSearch, structuralSharing: true })
  return <RostersRoute search={search} guestDraft={guestDraft} sort={sort} grouping={grouping} notices={notices} rows={rows} sent={sent} />
}
