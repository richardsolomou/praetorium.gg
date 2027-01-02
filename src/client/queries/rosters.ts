import { currentReference, loadOfflineDatasheets, offlineDatasheets, referenceData } from '../offline/runtime'
import { infiniteQueryOptions, keepPreviousData, type QueryClient, queryOptions } from '@tanstack/react-query'
import type { FormatRuleId, OptionalRuleId } from '../../core/battleFormat'
import { loadoutListRead } from '../../core/loadoutRead'
import type { RosterPick } from '../../core/roster'
import type { FactionDatasheet } from '../../contracts/catalogue'
import type { PlayedArmyFilter, RosterAudience, RosterDiscoveryCursor, RosterDiscoveryFilter } from '../../core/rosterDiscovery'
import type { RosterSort } from '../../core/rosterSort'
import type { TournamentDiscoveryCursor, TournamentDiscoveryFilter } from '../../core/tournamentDiscovery'
import type { TrendingCursor, TrendingFilters } from '../../core/rosterTrending'
import type { SavedListCursor } from '../../core/savedLists'
import {
  collection,
  collectionCounts,
  collectionUnits,
  collectionProgress,
  collectionWishes,
  collectionCountsAs,
  collectionPhotos,
  collectionPhotoShows,
  datasheetPhotos,
  fieldedDatasheets,
  wishlistSuggestions,
  ownRosterSuggestions,
  datasheet,
  abilitySearchFields,
  datasheetOfferedBy,
  discoverRosters,
  discoverPlayedArmies,
  discoverTournamentLists,
  discoverTrendingRosters,
  topFinishUnitCounts,
  topFinishUnitLists,
  tournamentListComparison,
  winningList,
  tournamentLists,
  rosterViewCounts,
  discoverCounts,
  savedListKeys,
  savedLists,
  factionDatasheets,
  homeRosters,
  loadoutDatasheets,
  priceRoster,
  unitBattleDetails,
  rosterAccess,
  rosterBootstrap,
  rosterHistory,
  rosterRevisionComparison,
  rosterVariantComparison,
  rosterLoans,
  rostersLentToMe,
  savedRosterLoadoutDatasheets,
  savedRosterSummaries,
  savedRosterPage,
  sharedRoster,
  reminderAbilities,
  unitLoadouts,
  units,
} from '../functions'
import { isOffline } from '../offline/reads'
import { inFamilies, savedRosterFamilies } from '../productSignals'
import { battleFeedQuery } from './battles'
import { referenceStaleTime, requirePage, SSR_STALE_TIME } from './shared'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../../core/rosterLibrary'
import { byId, chunks } from '../../core/collections'
import { WINNING_FACETS } from '../../core/winningListCounts'
import { facetsOf, periodSearch } from '../searchParams'
import { heldTournamentListsPage } from '../features/rosters/heldTournamentLists'
import type { WinningSearch } from '../features/rosters/rosterSearch'
import type { DiscoverCountsFilter, RosterViewCountsFilter } from '../../core/discoverCounts'
import {
  collectionCountsKey,
  collectionKey,
  collectionUnitsKey,
  collectionProgressKey,
  collectionWishesKey,
  collectionCountsAsKey,
  datasheetPhotosKey,
  factionDatasheetsKey,
  fieldedDatasheetsKey,
  wishlistSuggestionsKey,
  ownRosterSuggestionsKey,
  homeRostersKey,
  rosterAccessKey,
  rosterBootstrapKey,
  rosterHistoryKey,
  rosterRevisionComparisonKey,
  rosterVariantComparisonKey,
  savedRosterPageKey,
  savedRosterSummariesKey,
  sharedRosterKey,
  unitLoadoutsKey,
  rosterPriceKey,
  savedListKeysKey,
  savedListsKey,
} from './queryKeys'

export const unitLoadoutsQuery = () =>
  queryOptions({ queryKey: unitLoadoutsKey(), queryFn: () => unitLoadouts(), staleTime: SSR_STALE_TIME })

/** Never saved for offline reading: a battle whose player narrows its audience must leave the page on the next read. */
export const playedArmiesQuery = (filter: PlayedArmyFilter, includeEngagement?: true) =>
  battleFeedQuery(['played-armies', filter, ...(includeEngagement ? ['engagement'] : [])], (before) =>
    discoverPlayedArmies({ data: { ...filter, before, includeEngagement } }),
  )

/**
 * A count from other filters never stands in, as it would refuse a choice, and an open tab reads again once the
 * server's hold is over so a value a change made available is never left greyed out.
 */
export const rosterViewCountsQuery = (filter: RosterViewCountsFilter) =>
  queryOptions({
    queryKey: ['roster-view-counts', filter],
    queryFn: () => rosterViewCounts({ data: filter }),
    staleTime: 30_000,
    refetchInterval: COUNTS_HOLD_MS,
  })

/** As long as the server holds the public-roster and played-army reads the counts come from. */
const COUNTS_HOLD_MS = 60_000

/**
 * The last answer stays while the next loads, and an open page reads again once the server's hold is over
 * (`rosterViewCountsQuery`).
 */
export const discoverCountsQuery = (filter: DiscoverCountsFilter) =>
  queryOptions({
    queryKey: ['discover-counts', filter],
    queryFn: () => discoverCounts({ data: filter }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchInterval: COUNTS_HOLD_MS,
  })

/**
 * Null lists while the server is still reading them; the first page also holds the filters' choices and counts, over
 * every list.
 */
export const tournamentListsQuery = (search: WinningSearch) => {
  const filter = { ...facetsOf(search, WINNING_FACETS), ...periodSearch(search), ...(search.q ? { q: search.q } : {}) }
  return infiniteQueryOptions({
    queryKey: ['tournament-lists', filter],
    // The tab loads every list once it is idle, and this device then answers in the server's place.
    queryFn: async ({ pageParam }) => {
      const asked = { ...filter, after: pageParam }
      return (await heldTournamentListsPage(asked)) ?? (await tournamentLists({ data: asked }))
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
    staleTime: SSR_STALE_TIME,
    // The first import after a deploy or rules change takes minutes, so an open tab picks up lists as they are checked.
    refetchInterval: (query) => (query.state.data?.pages.some((page) => page.checking) ? 15_000 : false),
  })
}

export const discoveredTournamentListsQuery = (filter: TournamentDiscoveryFilter) =>
  infiniteQueryOptions({
    queryKey: ['discovered-tournament-lists', filter],
    queryFn: ({ pageParam }) => discoverTournamentLists({ data: { ...filter, before: pageParam } }),
    initialPageParam: null as TournamentDiscoveryCursor | null,
    getNextPageParam: (page) => page.nextCursor,
    staleTime: SSR_STALE_TIME,
    refetchInterval: (query) => (query.state.data?.pages.some((page) => page.checking) ? 15_000 : false),
  })

export const trendingRostersQuery = (filters: TrendingFilters) =>
  infiniteQueryOptions({
    queryKey: ['trending-rosters', filters],
    queryFn: ({ pageParam }) => discoverTrendingRosters({ data: { ...filters, before: pageParam } }),
    initialPageParam: null as TrendingCursor | null,
    getNextPageParam: (page) => page.nextCursor,
    staleTime: SSR_STALE_TIME,
  })

/** Never kept for offline reading: a list its owner hides since must read as unavailable. */
export const savedListsQuery = () =>
  infiniteQueryOptions({
    queryKey: savedListsKey(),
    queryFn: ({ pageParam }) => savedLists({ data: { before: pageParam } }),
    initialPageParam: null as SavedListCursor | null,
    getNextPageParam: (page) => page.nextCursor,
    staleTime: SSR_STALE_TIME,
  })

/** By `discoverListKey`. */
export const savedListKeysQuery = () =>
  queryOptions({ queryKey: savedListKeysKey(), queryFn: () => savedListKeys(), staleTime: SSR_STALE_TIME })

export const TOURNAMENT_LIST_SOURCES = [
  { name: 'Listhammer', url: 'https://listhammer.info/' },
  { name: '40k Stats', url: 'https://40kstats.tabletopbattles.com/#t4' },
  { name: 'Mini Headquarters', url: 'https://miniheadquarters.com/tournaments/individual/' },
] as const

/** Null while the server is still reading the finishes. */
export const topFinishUnitCountsQuery = (catalogueId: string) =>
  queryOptions({
    queryKey: ['top-finish-unit-counts', catalogueId],
    queryFn: () => topFinishUnitCounts({ data: { catalogueId } }),
    staleTime: SSR_STALE_TIME,
  })

/** Newest first; null while the server is still reading them. */
export const topFinishUnitListsQuery = (catalogueId: string, entryId: string) =>
  queryOptions({
    queryKey: ['top-finish-unit-lists', catalogueId, entryId],
    queryFn: () => topFinishUnitLists({ data: { catalogueId, entryId } }),
    staleTime: SSR_STALE_TIME,
  })

/** Null while the server is still reading the lists. */
export const tournamentListComparisonQuery = (catalogueId: string, battleSize: number) =>
  queryOptions({
    queryKey: ['tournament-list-comparison', catalogueId, battleSize],
    queryFn: () => tournamentListComparison({ data: { catalogueId, battleSize } }),
    staleTime: SSR_STALE_TIME,
    // Lists still being measured in the background join the answer as they are done, and fresh figures replace stand-ins.
    refetchInterval: ({ state: { data } }) => (data?.waiting ? 2000 : data === null || data?.standIn ? 15_000 : false),
  })

export const winningListQuery = (id: string) =>
  queryOptions({
    queryKey: ['winning-list', id],
    queryFn: () => winningList({ data: { id } }),
    staleTime: SSR_STALE_TIME,
    // The one failure is a list no longer shown, which asking again will not change.
    retry: false,
  })

/** Never saved for offline reading: a roster made private must leave the page on the next read. */
export const discoveredRostersQuery = (
  filter: RosterDiscoveryFilter,
  audience: RosterAudience,
  sort: RosterSort,
  /** Counts engagement, and leaves out lists that don't spend their points. */
  discover?: true,
) =>
  infiniteQueryOptions({
    queryKey: ['discovered-rosters', audience, sort, filter, ...(discover ? ['discover'] : [])],
    queryFn: ({ pageParam }) =>
      discoverRosters({ data: { ...filter, audience, sort, before: pageParam, includeEngagement: discover, discover } }).then(
        requirePage('roster discovery read'),
      ),
    initialPageParam: null as RosterDiscoveryCursor | null,
    getNextPageParam: (page) => page.nextCursor,
    staleTime: SSR_STALE_TIME,
  })

export const collectionQuery = () => queryOptions({ queryKey: collectionKey(), queryFn: () => collection(), staleTime: SSR_STALE_TIME })
/** Changes only with the snapshot. */
export const collectionUnitsQuery = () =>
  queryOptions({ queryKey: collectionUnitsKey(), queryFn: () => collectionUnits(), staleTime: Infinity })
export const fieldedDatasheetsQuery = () =>
  queryOptions({ queryKey: fieldedDatasheetsKey(), queryFn: () => fieldedDatasheets(), staleTime: SSR_STALE_TIME })
export const wishlistSuggestionsQuery = () =>
  queryOptions({ queryKey: wishlistSuggestionsKey(), queryFn: () => wishlistSuggestions(), staleTime: SSR_STALE_TIME })
export const ownRosterSuggestionsQuery = () =>
  queryOptions({ queryKey: ownRosterSuggestionsKey(), queryFn: () => ownRosterSuggestions(), staleTime: SSR_STALE_TIME })
export const collectionCountsQuery = () =>
  queryOptions({ queryKey: collectionCountsKey(), queryFn: () => collectionCounts(), staleTime: SSR_STALE_TIME })
/** Only datasheets with built models appear; the rest have none built or painted. */
export const collectionProgressQuery = () =>
  queryOptions({ queryKey: collectionProgressKey(), queryFn: () => collectionProgress(), staleTime: SSR_STALE_TIME })
export const collectionCountsAsQuery = () =>
  queryOptions({ queryKey: collectionCountsAsKey(), queryFn: () => collectionCountsAs(), staleTime: SSR_STALE_TIME })
export const collectionWishesQuery = () =>
  queryOptions({ queryKey: collectionWishesKey(), queryFn: () => collectionWishes(), staleTime: SSR_STALE_TIME })
/** Never saved for offline reading: a photo whose owner stops sharing must leave the page on the next read. */
export const datasheetPhotosQuery = (entryId: string) =>
  queryOptions({
    queryKey: datasheetPhotosKey(entryId),
    queryFn: () => datasheetPhotos({ data: { entryId } }),
    staleTime: SSR_STALE_TIME,
  })
export const collectionPhotosQuery = () =>
  queryOptions({ queryKey: ['collection-photos'], queryFn: () => collectionPhotos(), staleTime: SSR_STALE_TIME })
export const collectionPhotoShowsQuery = () =>
  queryOptions({ queryKey: ['collection-photo-shows'], queryFn: () => collectionPhotoShows(), staleTime: SSR_STALE_TIME })

export const unitsQuery = (
  catalogueId: string,
  battleSize?: number,
  waivedRules: readonly FormatRuleId[] = [],
  detachmentIds: readonly string[] = [],
) =>
  queryOptions({
    queryKey: ['units', catalogueId, battleSize ?? null, waivedRules, detachmentIds],
    queryFn: ({ signal }) =>
      units({
        data: {
          catalogueId,
          detachmentIds: [...detachmentIds],
          query: '',
          ...(battleSize === undefined ? {} : { battleSize }),
          waivedRules: [...waivedRules],
        },
        signal,
      }),
    enabled: Boolean(catalogueId),
    staleTime: Infinity,
  })

/** What the picker's own fields leave out, so its search finds what the site's does. */
export const abilitySearchFieldsQuery = (catalogueId: string) =>
  queryOptions({
    queryKey: ['ability-search-fields', catalogueId],
    queryFn: () => abilitySearchFields({ data: { catalogueId } }),
    staleTime: Infinity,
  })

export const datasheetOfferedByQuery = (entryId: string, catalogueIds: readonly string[]) =>
  queryOptions({
    queryKey: ['datasheet-offered-by', entryId, catalogueIds],
    queryFn: ({ signal }) => datasheetOfferedBy({ data: { entryId, catalogueIds: [...catalogueIds] }, signal }),
    enabled: Boolean(entryId && catalogueIds.length),
    staleTime: Infinity,
  })

export const factionDatasheetsQuery = (catalogueId: string, query: string) =>
  queryOptions({
    queryKey: factionDatasheetsKey(catalogueId, query),
    networkMode: 'always',
    initialData: () => offlineDatasheets(catalogueId, query) ?? undefined,
    // Only the service searches what abilities do, so a device's own answer to a search stands until the service's arrives.
    initialDataUpdatedAt: () => (query.trim() ? 0 : currentReference() ? Date.now() : (referenceData()?.savedAt ?? 0)),
    queryFn: async ({ client }) => {
      const saved = await loadOfflineDatasheets(catalogueId, query)
      const current = client.getQueryData<FactionDatasheet[]>(factionDatasheetsKey(catalogueId, query))
      if (typeof window !== 'undefined' && !navigator.onLine && current !== undefined) return current
      if (saved && currentReference() && (!query.trim() || !navigator.onLine)) return saved
      try {
        return await factionDatasheets({ data: { catalogueId, query } })
      } catch (error) {
        if (current !== undefined) return current
        if (saved) return saved
        throw error
      }
    },
    enabled: Boolean(catalogueId),
    // A current download is otherwise fresh for good, which would keep its own answer to a search.
    staleTime: query.trim() ? 30_000 : referenceStaleTime,
  })

/** `at` is when the battle took the list, where known. */
export type Fielded = { at?: number } | false

export const fieldedRequest = (fielded: Fielded) => (fielded ? { fielded: true, fieldedAt: fielded.at } : {})

/** Named only where it differs from the pick's, as an ally's does; the server reads either alike. */
const listBook = (catalogueId: string, listCatalogueId: string | undefined) =>
  listCatalogueId && listCatalogueId !== catalogueId ? [listCatalogueId] : []

export const datasheetQuery = (
  catalogueId: string,
  entryId: string,
  detachmentIds: readonly string[] = [],
  picks: readonly RosterPick[] = [],
  pickIndex: number | null = null,
  everyWeapon = false,
  fielded: Fielded = false,
  /** Where the pick is read with another book, as an allied pick is. */
  listCatalogueId?: string,
) =>
  queryOptions({
    queryKey: [
      'datasheet',
      catalogueId,
      entryId,
      detachmentIds,
      picks,
      pickIndex,
      everyWeapon,
      fielded,
      ...listBook(catalogueId, listCatalogueId),
    ],
    queryFn: ({ signal }) =>
      datasheet({
        data: {
          catalogueId,
          ...(listBook(catalogueId, listCatalogueId).length ? { listCatalogueId } : {}),
          entryId,
          detachmentIds: [...detachmentIds],
          picks: [...picks],
          pickIndex,
          everyWeapon,
          ...fieldedRequest(fielded),
        },
        signal,
      }),
    enabled: Boolean(catalogueId && entryId),
    staleTime: Infinity,
  })

const datasheetLoads = new WeakMap<object, { request: number; resolvedAt: number }>()

/** How long the datasheets took to arrive and when, for measuring how long they then take to draw. */
export const datasheetLoad = (sheets: object) => datasheetLoads.get(sheets)

/** Lets the builder count the alerts a battle would give the list. */
export const reminderAbilitiesQuery = (catalogueId: string, detachmentIds: readonly string[], picks: readonly RosterPick[]) =>
  queryOptions({
    queryKey: ['reminder-abilities', catalogueId, detachmentIds, picks],
    queryFn: ({ signal }) => reminderAbilities({ data: { catalogueId, detachmentIds: [...detachmentIds], picks: [...picks] }, signal }),
    enabled: Boolean(catalogueId && picks.length),
    placeholderData: keepPreviousData,
  })

export const loadoutDatasheetsQuery = (
  catalogueId: string,
  entryId: string,
  detachmentIds: readonly string[],
  picks: readonly RosterPick[],
  pickIndex: number | null,
  persistedRoster?: { id: string },
  fielded: Fielded = false,
  /** Where the pick is read with another book, as an allied pick is. */
  listCatalogueId?: string,
) =>
  queryOptions({
    queryKey: persistedRoster
      ? ['saved-roster-loadout-datasheets', persistedRoster.id, pickIndex]
      : [
          'loadout-datasheets',
          catalogueId,
          entryId,
          detachmentIds,
          loadoutListRead(picks, pickIndex),
          fielded,
          ...listBook(catalogueId, listCatalogueId),
        ],
    queryFn: async ({ signal }) => {
      const startedAt = performance.now()
      const result =
        persistedRoster && pickIndex !== null
          ? await savedRosterLoadoutDatasheets({
              data: { id: persistedRoster.id, pickIndex },
              signal,
            })
          : await loadoutDatasheets({
              data: {
                catalogueId,
                ...(listBook(catalogueId, listCatalogueId).length ? { listCatalogueId } : {}),
                entryId,
                detachmentIds: [...detachmentIds],
                picks: [...picks],
                pickIndex,
                ...fieldedRequest(fielded),
              },
              signal,
            })
      const resolvedAt = performance.now()
      if (result) datasheetLoads.set(result, { request: resolvedAt - startedAt, resolvedAt })
      return result
    },
    enabled: Boolean((persistedRoster && pickIndex !== null) || (catalogueId && entryId)),
    staleTime: Infinity,
  })

export const priceQuery = (
  catalogueId: string,
  detachmentIds: readonly string[],
  disposition: string | null,
  limit: number,
  picked: readonly RosterPick[],
  waivedRules: readonly FormatRuleId[] = [],
  borrowedDetachmentId: string | null = null,
  optionalRules: readonly OptionalRuleId[] = [],
  includeUnitLimits = false,
  fielded: Fielded = false,
) => {
  const data = {
    includeUnitLimits,
    ...fieldedRequest(fielded),
    catalogueId,
    detachmentIds: [...detachmentIds],
    disposition,
    borrowedDetachmentId,
    limit,
    units: [...picked],
    waivedRules: [...waivedRules],
    optionalRules: [...optionalRules],
  }
  return queryOptions({
    queryKey: rosterPriceKey(data),
    queryFn: ({ signal }) => priceRoster({ data, signal }),
    enabled: Boolean(catalogueId),
    staleTime: SSR_STALE_TIME,
  })
}

export const setupPriceQuery = (
  setup: {
    catalogueId: string
    detachmentIds: readonly string[]
    disposition: string | null
    limit: number
    waivedRules?: readonly FormatRuleId[]
    borrowedDetachmentId?: string | null
    optionalRules?: readonly OptionalRuleId[]
    fielded?: Fielded
  },
  picked: readonly RosterPick[],
  includeUnitLimits = false,
) =>
  priceQuery(
    setup.catalogueId,
    setup.detachmentIds,
    setup.disposition,
    setup.limit,
    picked,
    setup.waivedRules,
    setup.borrowedDetachmentId ?? null,
    setup.optionalRules,
    includeUnitLimits,
    setup.fielded,
  )

/** For judging embarks as setup will. */
export const unitBattleDetailsQuery = (catalogueId: string, entryIds: readonly string[]) => {
  const data = { catalogueId, entryIds: [...new Set(entryIds)].toSorted() }
  return queryOptions({
    queryKey: ['unit-battle-details', data.catalogueId, data.entryIds],
    queryFn: ({ signal }) => unitBattleDetails({ data, signal }),
    enabled: Boolean(catalogueId) && data.entryIds.length > 0,
    staleTime: referenceStaleTime,
  })
}

export const savedRosterSummariesQuery = () =>
  queryOptions({
    queryKey: savedRosterSummariesKey(),
    queryFn: ({ signal }) => savedRosterSummaries({ signal }),
    staleTime: SSR_STALE_TIME,
  })
/** Null once the reader can no longer open it. */
export const sharedRosterQuery = (id: string) =>
  queryOptions({
    queryKey: sharedRosterKey(id),
    queryFn: ({ signal }) => sharedRoster({ data: { id }, signal }),
    staleTime: SSR_STALE_TIME,
  })
type SavedRosterRow = Awaited<ReturnType<typeof savedRosterPage>>[number]
let queuedRows: { id: string; resolve: (row: SavedRosterRow | null) => void; reject: (error: unknown) => void }[] = []

/** Batches every row requested in the same task, within the bounds the server prices them in. */
function savedRosterRow(id: string) {
  return new Promise<SavedRosterRow | null>((resolve, reject) => {
    if (!queuedRows.length)
      setTimeout(() => {
        const queued = queuedRows
        queuedRows = []
        for (const ids of chunks([...new Set(queued.map((entry) => entry.id))], ROSTER_LIBRARY_BATCH_SIZE)) {
          const waiting = queued.filter((entry) => ids.includes(entry.id))
          savedRosterPage({ data: { ids } }).then(
            (rows) => {
              const found = byId(rows)
              for (const entry of waiting) entry.resolve(found.get(entry.id) ?? null)
            },
            (error: unknown) => {
              for (const entry of waiting) entry.reject(error)
            },
          )
        }
      })
    queuedRows.push({ id, resolve, reject })
  })
}

/** Null once it is no longer the player's. */
export const savedRosterPageQuery = (id: string) =>
  queryOptions({
    queryKey: savedRosterPageKey(id),
    queryFn: () => savedRosterRow(id),
    staleTime: SSR_STALE_TIME,
  })
export const homeRostersQuery = () =>
  queryOptions({ queryKey: homeRostersKey(), queryFn: ({ signal }) => homeRosters({ signal }), staleTime: SSR_STALE_TIME })
export const rosterBootstrapQuery = (id: string) =>
  queryOptions({
    queryKey: rosterBootstrapKey(id),
    queryFn: ({ signal }) => rosterBootstrap({ data: { id }, signal }),
    staleTime: SSR_STALE_TIME,
  })

export function invalidateSavedRosters(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ predicate: inFamilies(savedRosterFamilies) })
}

export const rosterLoansQuery = (id: string) =>
  queryOptions({
    queryKey: ['roster-loans', id],
    queryFn: ({ signal }) => rosterLoans({ data: { id }, signal }),
    staleTime: SSR_STALE_TIME,
  })

export const rostersLentToMeQuery = () =>
  queryOptions({ queryKey: ['rosters-lent-to-me'], queryFn: ({ signal }) => rostersLentToMe({ signal }), staleTime: SSR_STALE_TIME })

/**
 * A list's versions, newest first, a page at a time; read only by its owner, and only with a connection, since the device
 * keeps no history. Read afresh each time the pane opens.
 */
export const rosterHistoryQuery = (id: string) =>
  infiniteQueryOptions({
    queryKey: rosterHistoryKey(id),
    queryFn: ({ pageParam, signal }) => rosterHistory({ data: { id, before: pageParam }, signal }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (page) => page?.olderBefore ?? undefined,
    staleTime: 0,
    refetchOnWindowFocus: () => !isOffline(),
  })

/** A version's units, for marking what the list as it is being edited changed since it. A version never changes. */
export const rosterRevisionComparisonQuery = (id: string) =>
  queryOptions({
    queryKey: rosterRevisionComparisonKey(id),
    queryFn: ({ signal }) => rosterRevisionComparison({ data: { id }, signal }),
    staleTime: Infinity,
  })

export const rosterVariantComparisonQuery = (id: string, against: string) =>
  queryOptions({
    queryKey: rosterVariantComparisonKey(id, against),
    queryFn: ({ signal }) => rosterVariantComparison({ data: { id, against }, signal }),
    staleTime: SSR_STALE_TIME,
    // Offline, a held comparison stays as it is rather than trying a read that can't reach the server.
    refetchOnWindowFocus: () => !isOffline(),
    refetchOnMount: () => !isOffline(),
    // The app's queries run whatever the connection, which leaves reconnecting to them; this one reads again when it returns.
    refetchOnReconnect: true,
  })

export const rosterAccessQuery = (id: string) =>
  queryOptions({
    queryKey: rosterAccessKey(id),
    queryFn: ({ signal }) => rosterAccess({ data: { id }, signal }),
    staleTime: SSR_STALE_TIME,
  })
