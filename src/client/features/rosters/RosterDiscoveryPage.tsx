import { editionFamilyId } from '../../../core/catalogueEdition'
import { GuideHelp } from '../onboarding/GuideHelp'
import { keepPreviousData, useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { Bookmark, Copy, Eye, ScrollText, Swords, Users, X } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import { posthog } from 'posthog-js'
import { Button } from '@/components/ui/button'
import { buttonClass } from '../../components/buttonClass'
import { ROSTER_SEARCH_MAX_LENGTH, type RosterAudience } from '../../../core/rosterDiscovery'
import { type Facet, facetText, parseFacet } from '../../../core/listFilter'
import { byId, chunks, groupBy, uniqueBy } from '../../../core/collections'
import { ROSTER_PICKS_MAX } from '../../../core/roster'
import { detachmentRefusal } from '../../components/rosterSetup'
import { GAME_SIZES, battleSizeOptionLabel } from '../../../core/battle'
import { tallyOf } from '../../../core/facetCounts'
import { PageContent, PageHeader } from '../../components/Page'
import { PageState } from '../../components/PageState'
import { ungrouped } from '../../components/SearchableSelect'
import { copyPlayedArmy, copyRoster, recordDiscoveryCopy, recordDiscoveryOpen, winningList } from '../../functions'
import { toast } from 'sonner'
import { useFavouriteFactions } from '../../favouriteFactions'
import {
  discoveredRostersQuery,
  discoveredTournamentListsQuery,
  factionIndexQuery,
  factionQuery,
  friendshipsQuery,
  gameReferencesQuery,
  invalidateSavedRosters,
  meQuery,
  playedArmiesQuery,
  priceQuery,
  type QueryData,
  rosterViewCountsQuery,
  discoverCountsQuery,
  savedListsQuery,
  trendingRostersQuery,
  unitsQuery,
} from '../../queries'
import { useListFactions } from '../../listFactions'
import { errorMessage } from '../../queryClient'
import { showsOptionalDatasheet, useHiddenDatasheetSources } from '../../datasheetSources'
import { factionSelectGroups } from './builder/factions'
import { CreateRoster } from './CreateRoster'
import { DiscoverSortMenu, NO_MATCHES_BESIDE_FILTERS, RosterSortMenu, ROSTER_ASSESSMENT_DIMENSIONS } from './RosterFilters'
import { factionFamilies } from './factionFamilies'
import { countedDimension, FilterBar, type FilterDimension, updatingClass } from '../../components/FilterBar'
import { NoFilterMatches } from '../../components/NoFilterMatches'
import { facetsOf, periodSearch } from '../../searchParams'
import { countLabel } from '../../text'
import { RosterImport } from './RosterImport'
import { SectionHeading } from '../../components/SectionHeading'
import {
  ROSTER_ROW,
  rosterCardStyle,
  ROSTER_ROW_ACTIONS,
  ROSTER_ROW_FOOT,
  ROSTER_ROW_LINK,
  ROSTER_ROWS,
  RosterSummary,
  RosterSummarySkeleton,
  rosterTitle,
  SkeletonText,
} from './RosterSummary'
import { RosterViews } from './RosterViews'
import { SaveListToggle } from './SaveListToggle'
import { useSavedLists } from '../../savedLists'
import { useAccountPrompt } from './AccountPrompt'
import { peekGuestDraft } from './guestDraft'
import { copyPlayedArmyToDevice, copyRosterToDevice, useNewRoster } from './newRoster'
import { useClientValue, useHydrated } from '../../useClientValue'
import { Problem } from '../../components/Problem'
import { FactionMark } from '../../components/FactionMark'
import { battleOutcomeStage } from '../../battleStage'
import { OwnerLink } from './OwnerLink'
import { DISCOVER_FACETS, DISCOVERY_FACETS, type DiscoverSearch } from './rosterSearch'
import {
  chosenFactionsOf,
  DISCOVER_SOURCES,
  discoverCountsFilter,
  wholeTally,
  discoverSources,
  discoveryFilter,
  playedFilter,
  tournamentFilter,
  trendingFilters,
} from './discoveryFilters'
import { PLACING_GROUPS, PLAYERS_GROUPS, WinningListCard, type WinningList } from './WinningListsPage'
import { openWinningImport } from './winningListImport'
import { TournamentListSources } from './TournamentListSources'
import { MostTaken, narrowing } from './MostTaken'
import { showsShares, tournamentShares } from './tournamentShares'
import { useLoadNear } from '../../components/LoadMore'
import { VirtualRosterRows } from './VirtualRosterRows'
import { ROSTER_ACTIVITY_BATCH_SIZE, ROSTER_ENGAGEMENT_DAYS, type DiscoverList, type RosterActivity } from '../../../core/rosterTrending'
import { ACTIVITY_COUNTS_SLOT, LiveRosterActivity, RosterActivityCounts } from './RosterActivityCounts'
import { useDiscoverReloadScroll } from './discoverScroll'
import { shortName } from './builder/factions'
import { loadoutNames, loadoutParts, settableUnits, unitOf, withLoadouts } from './loadoutDimensions'
import { isLoadout } from '../../../core/fieldedUnits'
import { UnitLikeDialog } from './UnitLikeDialog'
import { unitAddressing } from './unitAddress'

/** The page's stacks of lists run to a phone's edges, each card's text on the gutter. */
const BLED_ROWS = `phone-bleed ${ROSTER_ROWS}`

type IndexedFactions = NonNullable<QueryData<typeof factionIndexQuery>>['factions']
type DiscoveredPage = QueryData<typeof discoveredRostersQuery>
type DiscoveredEntry = DiscoveredPage['rosters'][number]
/** A Discover row, or a saved one whose owner stays unnamed because only its unlisted link reaches it. */
type Discovered = Omit<DiscoveredEntry, 'activity' | 'owner'> & { owner: DiscoveredEntry['owner'] | null }
type PlayedArmy = Omit<QueryData<typeof playedArmiesQuery>['armies'][number], 'activityAt' | 'activity'>

/** Rows enough to fill a tall screen, so neither placeholders nor a fresh answer leave a gap below them. */
const SCREEN_ROWS = 10
const SIZE_GROUPS = ungrouped(GAME_SIZES.map((size) => ({ label: battleSizeOptionLabel(size), value: String(size.limit) })))
const RESULT_GROUPS = ungrouped([
  { label: 'Won', value: 'won' },
  { label: 'Lost', value: 'lost' },
  { label: 'Drawn', value: 'drawn' },
])

/**
 * Other players' public rosters, a signed-in player's friends' public rosters, armies from finished public battles, or the
 * lists a player saved from any of them.
 */
export function RosterDiscoveryPage({
  view,
  search: address,
}: {
  view: RosterAudience | 'played' | 'discover' | 'saved'
  search: DiscoverSearch
}) {
  const discover = view === 'discover'
  const saved = view === 'saved'
  const sources = discoverSources(address)
  const trending = discover && address.order === 'trending'
  const played = view === 'played'
  const navigate = useNavigate()
  const path = useRouterState({ select: (state) => state.location.href })
  const { data: me } = useQuery(meQuery())
  const indexResult = useQuery(factionIndexQuery())
  const factions = indexResult.data?.factions ?? []
  const chosenFactions = chosenFactionsOf(discoveryFilter(address, factions), factions)
  const hidden = useHiddenDatasheetSources()
  // Keep the full set for resolving unit filters from saved links and offer only the visible sources in the picker.
  const unitLists = useQueries({ queries: chosenFactions.map((faction) => unitsQuery(faction.id)) })
  const offered = unitLists.flatMap(({ data = [] }, index) =>
    data.map((unit) => ({
      ...unit,
      catalogueId: chosenFactions[index]!.id,
      from: unit.alliedFaction ? shortName(unit.alliedFaction) : chosenFactions[index]!.displayName,
    })),
  )
  // An entry ID one chosen army lists and another holds as its unit's second keeps its row.
  const unique = uniqueBy([...offered.filter((unit) => !unit.listedAs), ...offered.filter((unit) => unit.listedAs)], (unit) => unit.id)
  // The address names units by slug, which the filters read as the IDs of the units the chosen factions offer.
  const addressing = unitAddressing(offered)
  const search = addressing.read(address)
  const ready = (!search.faction || indexResult.isSuccess) && (!address.unit || unitLists.every((list) => list.isSuccess))
  const filter = discoveryFilter(search, factions)
  const facets = facetsOf(search, [...DISCOVER_FACETS, ...DISCOVERY_FACETS])
  const { favourites } = useFavouriteFactions(Boolean(me))
  const { data: references } = useQuery(gameReferencesQuery())
  const tournament = useInfiniteQuery({
    ...discoveredTournamentListsQuery(tournamentFilter(search, factions)),
    enabled: discover && sources.tournament && ready,
    placeholderData: keepPreviousData,
  })
  const trendingRows = useInfiniteQuery({
    ...trendingRostersQuery(trendingFilters(search, factions)),
    enabled: discover && search.order === 'trending' && ready,
    placeholderData: keepPreviousData,
  })
  const { data: friendships } = useQuery({ ...friendshipsQuery(), enabled: view === 'friends' && Boolean(me) })
  const families = factionFamilies(factions)
  const details = useQueries({ queries: chosenFactions.map((faction) => factionQuery(faction.id)) })
  // Each faction's detachments with what its own data says they cost, and the battle sizes that price them.
  const factionGroups = factionSelectGroups(
    families.map((faction) => ({ ...faction, id: faction.slug })),
    new Set(families.filter((faction) => favourites.has(faction.id)).map((faction) => faction.slug)),
  )
  const severalArmies = new Set(chosenFactions.map((faction) => editionFamilyId(faction.id))).size > 1
  const emblems = new Map(factionGroups.flatMap(({ items }) => items.map(({ value, faction }) => [value, faction] as const)))
  const offeredDetachments = byId(
    chosenFactions.flatMap((faction, index) => {
      const detail = details[index]?.data
      const priced = byId(detail?.detachments ?? [])
      return faction.detachments.map(({ id, name }) => ({
        ...priced.get(id),
        id,
        name,
        faction: faction.displayName,
        // Within one faction every choice would wear the same emblem, which tells none apart.
        emblem: severalArmies ? emblems.get(faction.slug) : undefined,
        battleSizes: detail?.battleSizes,
      }))
    }),
  )
  // A list at any battle size the filter allows could take a combination, so it is refused only when every one refuses
  // it, with the reason the largest gives. A list is one faction's, so only that faction's choices limit it.
  const sizeLimits = facets.size?.in.length ? facets.size.in.map(Number) : GAME_SIZES.map(({ limit }) => limit)
  const refuseDetachment = (value: string, others: readonly string[]) => {
    const detachment = offeredDetachments.get(value)
    const chosen = others.flatMap((id) => offeredDetachments.get(id) ?? []).filter((other) => other.faction === detachment?.faction)
    if (!detachment || !chosen.length) return null
    const refusals = sizeLimits.map((limit) => detachmentRefusal(detachment, chosen, limit, [], detachment.battleSizes))
    return refusals.every(Boolean) ? refusals.at(-1)!.reason : null
  }
  const detachmentGroups = [...groupBy(offeredDetachments.values(), (detachment) => detachment.faction)].map(([label, detachments]) => ({
    label,
    items: detachments
      .toSorted((left, right) => (left.points ?? Infinity) - (right.points ?? Infinity) || left.name.localeCompare(right.name))
      .map(({ id, name, points, emblem }) => ({
        label: name,
        value: id,
        faction: emblem,
        ...(points == null
          ? {}
          : {
              content: (
                <>
                  {name}
                  <span className="text-faint"> · {points} DP</span>
                </>
              ),
            }),
      })),
  }))
  const chosenUnits = facets.unit?.in ?? []
  const unitValues = [...chosenUnits, ...(facets.unit?.out ?? [])]
  // Keep a saved filter editable even when its unit's source is hidden for new choices, or no row lists it (`unitAddressing`).
  const selectedUnitIds = new Set(unitValues.map(unitOf))
  const availableUnits = unique.filter((unit) => selectedUnitIds.has(unit.id) || (!unit.listedAs && showsOptionalDatasheet(unit, hidden)))
  const listedUnits = unique.filter((unit) => !unit.listedAs || selectedUnitIds.has(unit.id))
  const unitName = (id: string) => unique.find((unit) => unit.id === id)?.name
  // The Detachments chosen for one faction, which offer its Enhancements.
  const detachmentsOf = (catalogueId: string) =>
    (facets.detachment?.in ?? []).filter((id) =>
      chosenFactions.find((faction) => faction.id === catalogueId)?.detachments.some((detachment) => detachment.id === id),
    )
  // The empty list's limits say what a unit VS Data fields starts as, as the builder adds it: a datasheet no catalogue tree
  // builds, as every one of a rules version VS Data alone holds, prices only from that first pick.
  const emptyLists = useQueries({
    queries: chosenFactions.map((faction) => priceQuery(faction.id, detachmentsOf(faction.id), null, 2_000, [], [], null, [], true)),
  })
  // Price the visible units in roster-sized batches. This supplies loadout choices and names, not a playable roster.
  const priceBatches = chosenFactions.flatMap((faction, index) => {
    const empty = emptyLists[index]
    const firstPicks = new Map(empty?.data?.unitLimits?.flatMap((unit) => (unit.vs ? [[unit.id, unit.vs] as const] : [])))
    const picks = availableUnits.filter((unit) => unit.catalogueId === faction.id && !unit.alliedFaction)
    return chunks(picks, ROSTER_PICKS_MAX).map((batch) => ({
      faction: faction.id,
      query: {
        ...priceQuery(
          faction.id,
          detachmentsOf(faction.id),
          null,
          2_000,
          batch.map(({ id }) => ({ entryId: id, ...(firstPicks.has(id) ? { vs: firstPicks.get(id)! } : {}) })),
        ),
        enabled: Boolean(empty?.isSuccess),
      },
    }))
  })
  const priced = useQueries({ queries: priceBatches.map(({ query }) => query) })
  const settable = new Set(
    priced.flatMap(({ data }, index) => (data ? settableUnits(data.units, availableUnits, priceBatches[index]!.faction) : [])),
  )
  const likeNames = loadoutNames(priced.flatMap(({ data }) => data?.units ?? []))
  /** The Unit filter value whose loadout the dialog is setting. */
  const [refining, setRefining] = useState<string | null>(null)
  const own = new Map(chosenFactions.map((faction) => [faction.displayName, severalArmies ? emblems.get(faction.slug) : undefined]))
  const unitGroups = [...groupBy(availableUnits, (unit) => unit.from)]
    .toSorted(([left], [right]) => Number(own.has(right)) - Number(own.has(left)) || left.localeCompare(right))
    .map(([label, units]) => ({
      label,
      items: units
        .map(({ id, name }) => ({ label: name, value: id, faction: own.get(label) }))
        .toSorted((left, right) => left.label.localeCompare(right.label)),
    }))
  const dimensions: FilterDimension[] = [
    ...(discover ? [{ key: 'source', label: 'Source', groups: ungrouped([...DISCOVER_SOURCES]), pinned: true }] : []),
    { key: 'faction', label: 'Faction', groups: factionGroups, pinned: true },
    {
      key: 'detachment',
      label: 'Detachment',
      pinned: true,
      multiple: true,
      refuse: refuseDetachment,
      groups: detachmentGroups,
    },
    {
      key: 'unit',
      label: 'Unit',
      pinned: true,
      multiple: true,
      groups: withLoadouts(unitGroups, unitValues, (text) => loadoutParts(text, unitName, likeNames)),
      edit: {
        label: (option) => (isLoadout(option.value) ? `Edit loadout: ${option.label}` : `Set a loadout for ${option.label}`),
        onEdit: setRefining,
        offers: (value) => isLoadout(value) || settable.has(value),
      },
    },
    { key: 'size', label: 'Battle size', groups: SIZE_GROUPS, pinned: true },
    {
      key: 'disposition',
      label: 'Disposition',
      groups: ungrouped((references?.dispositions ?? []).map((disposition) => ({ label: disposition.name, value: disposition.id }))),
    },
    ...ROSTER_ASSESSMENT_DIMENSIONS,
    ...(view === 'friends'
      ? [
          {
            key: 'owner',
            label: 'Friend',
            pinned: true,
            groups: ungrouped((friendships?.friends ?? []).map((friend) => ({ label: friend.name, value: friend.id }))),
          },
        ]
      : []),
    ...(played || discover
      ? [
          { key: 'result', label: 'Battle result', groups: RESULT_GROUPS, pinned: played },
          { key: 'against', label: 'Against army', groups: factionGroups, pinned: played },
        ]
      : []),
  ]
  if (discover) {
    dimensions.push(
      { key: 'placing', label: 'Tournament placing', groups: PLACING_GROUPS },
      { key: 'players', label: 'Event size', groups: PLAYERS_GROUPS },
    )
  }
  // A visitor has no friends to list, so their Friends tab says what an account adds instead of asking.
  const signedOutFriends = !me && view === 'friends'
  // Each tab counts what each choice would leave beside the other filters, over the lists its own feed reads.
  const { data: discoverTally } = useQuery({
    ...discoverCountsQuery(discoverCountsFilter(search, factions)),
    enabled: discover && ready,
  })
  const tournamentOnly = discover && sources.tournament && !sources.community && !sources.played
  const { data: linesTally } = useQuery({
    ...discoverCountsQuery(narrowing(discoverCountsFilter(search, factions))),
    enabled: tournamentOnly && ready,
  })
  const { data: viewTally } = useQuery({
    ...rosterViewCountsQuery(
      view === 'played' ? { view, ...playedFilter(search, factions) } : { view: view === 'friends' ? view : 'public', ...filter },
    ),
    enabled: !discover && !saved && !signedOutFriends && ready,
  })
  const counts: Partial<Record<string, Record<string, number>>> | null | undefined = discover ? wholeTally(discoverTally) : viewTally
  // Faction choices are slugs, and a tab counts the family, whichever rules version each list used.
  const bySlug = (tally: Readonly<Record<string, number>>) =>
    Object.fromEntries(families.map((faction) => [faction.slug, tallyOf(tally, faction.family)]))
  // Every choice says how many lists it finds, nought included, and one that finds none cannot be chosen. A filter the
  // tally leaves uncounted, while a list it could count is not priced yet, says no number and refuses nothing.
  // Published lists alone also say what share takes each choice; mixed with other players' it would say little.
  const countedUnder = (
    tallies: Partial<Record<string, Record<string, number>>> | null | undefined,
    totals: Partial<Record<string, number>> | undefined,
  ) =>
    dimensions.map((dimension) => {
      const tally = tallies?.[dimension.key]
      if (!tally) return dimension
      return countedDimension(
        dimension,
        dimension.key === 'faction' || dimension.key === 'against' ? bySlug(tally) : tally,
        NO_MATCHES_BESIDE_FILTERS,
        showsShares(dimension.key, facets.faction) ? tournamentShares(totals?.[dimension.key]) : undefined,
      )
    })
  const counted = countedUnder(counts, tournamentOnly ? discoverTally?.outOf : undefined)
  const sort = search.sort ?? 'updated-desc'
  // Filters are read by unit ID and written back by slug.
  const choose = (next: DiscoverSearch, ranked = trending) =>
    void navigate({
      to: '/rosters',
      search: {
        view,
        sort: search.sort,
        ...next,
        unit: addressing.write(parseFacet(next.unit)),
        order: ranked ? 'trending' : undefined,
      },
      replace: true,
      resetScroll: false,
    })
  const chooseFacet = (key: string, facet: Facet | undefined) =>
    choose({
      ...search,
      [key]: facetText(facet),
      // A detachment belongs to the factions chosen, so it goes when they do.
      ...(key === 'faction' && !facet?.in.length ? { detachment: undefined } : {}),
    })
  const { sort: _sort, order: _order, ...filtersAddress } = address
  const active = Object.values(filtersAddress).filter(Boolean).length
  const dates = periodSearch(search)

  const result = useInfiniteQuery({
    ...discoveredRostersQuery(filter, view === 'friends' ? 'friends' : 'public', sort, discover || undefined),
    enabled: !played && !saved && (!discover || sources.community) && !signedOutFriends && ready,
    placeholderData: keepPreviousData,
  })
  const playedResult = useInfiniteQuery({
    ...playedArmiesQuery(playedFilter(search, factions), discover || undefined),
    enabled: (played || (discover && sources.played)) && ready,
    placeholderData: keepPreviousData,
  })
  const shown = result.data?.pages.flatMap((page) => page.rosters) ?? []
  const shownFactions = useListFactions(
    indexResult.data,
    shown.map((entry) => entry.roster.catalogueId),
  )
  const total = result.data?.pages[0]?.total ?? null
  // Only feeds these filters read can be updating; one they leave out keeps its last results until it is read again.
  const updating = // Neither tab reads a feed here, and a feed not being read holds its last answer for good.
    (
      saved || signedOutFriends
        ? []
        : discover
          ? [sources.community && result, sources.played && playedResult, sources.tournament && tournament, trending && trendingRows]
          : [played ? playedResult : result]
    ).some((query) => query && query.isPlaceholderData)
  const listed = played ? 'played armies' : view === 'friends' ? "friends' public rosters" : 'public rosters'

  const queryClient = useQueryClient()
  const create = useNewRoster()
  const draft = useClientValue(peekGuestDraft, null)
  const account = useAccountPrompt()
  // A visitor keeps one list; making another asks them to sign up first.
  const another = !me && draft ? () => account.ask('another-roster') : undefined
  const duplicate = useMutation({
    mutationFn: (entry: Discovered) =>
      me ? copyRoster({ data: { id: entry.roster.id, variant: false } }) : copyRosterToDevice(entry.roster.id),
    onSuccess: async ({ id }, entry) => {
      posthog.capture('roster_duplicated', {
        unit_count: entry.roster.unitCount,
        discovered: true,
        guest: !me,
        discovery_source: discover ? 'community' : undefined,
      })
      void recordDiscoveryCopy({ data: { source: 'community', id: entry.roster.id } }).catch(() => undefined)
      await invalidateSavedRosters(queryClient)
      await navigate({ to: '/rosters/$id', params: { id }, state: discover ? { discoverySource: 'community' } : {} })
      toast.success("You're editing the copy. The original is unchanged.")
    },
  })
  const copyPlayed = useMutation({
    mutationFn: (army: PlayedArmy) => {
      const data = { token: army.battle, playerId: army.player.id }
      return me ? copyPlayedArmy({ data }) : copyPlayedArmyToDevice(data)
    },
    onSuccess: async ({ id }, army) => {
      posthog.capture('roster_duplicated', {
        unit_count: army.unitCount,
        played: true,
        guest: !me,
        discovery_source: discover ? 'played' : undefined,
      })
      void recordDiscoveryCopy({ data: { source: 'played', id: army.battle, playerId: army.player.id } }).catch(() => undefined)
      await invalidateSavedRosters(queryClient)
      await navigate({ to: '/rosters/$id', params: { id }, state: discover ? { discoverySource: 'played' } : {} })
    },
  })

  return (
    <main className="w-full">
      <PageHeader
        title="Rosters"
        introduction
        description={
          discover
            ? 'Explore community rosters, armies fielded in battles, and tournament lists.'
            : 'Build, import, organize, and share your armies, or find one your friends and other players made public.'
        }
        help={discover ? <GuideHelp task="discover-lists">Discover guide</GuideHelp> : null}
        actions={
          <>
            <RosterImport onImport={me ? undefined : create.keepImported} blocked={another} />
            <CreateRoster factionOptions={factions} blocked={another} />
          </>
        }
      >
        <RosterViews view={view} />
      </PageHeader>
      <PageContent className="space-y-6">
        {saved ? null : (
          <div className="space-y-2">
            <FilterBar
              scope={`rosters:${view}`}
              onboarding="discover-filters"
              label="Roster"
              query={search.q ?? ''}
              onQuery={(next) => choose({ ...search, q: next.trim() || undefined })}
              placeholder={
                discover
                  ? 'Search lists…'
                  : played
                    ? 'Search armies, players, factions, opponents…'
                    : 'Search rosters, players, factions, detachments…'
              }
              maxQueryLength={ROSTER_SEARCH_MAX_LENGTH}
              dimensions={counted}
              value={facets}
              onChange={chooseFacet}
              period={
                played
                  ? {
                      label: 'Played',
                      value: dates,
                      onChange: (next) => choose({ ...search, period: undefined, from: undefined, to: undefined, ...next }),
                    }
                  : undefined
              }
              onClear={() => choose({})}
              sort={
                discover ? (
                  <DiscoverSortMenu trending={trending} onChange={(ranked) => choose(search, ranked)} />
                ) : played ? null : (
                  <RosterSortMenu
                    value={sort}
                    onChange={(chosen) => choose({ ...search, sort: chosen === 'updated-desc' ? undefined : chosen })}
                  />
                )
              }
              updating={updating}
              summary={!discover && !played && active > 0 && total !== null ? countLabel(total, 'roster') : null}
            />
            <MostTaken
              dimensions={tournamentOnly ? countedUnder(wholeTally(linesTally), linesTally?.outOf) : counted}
              value={facets}
              onChange={chooseFacet}
            />
          </div>
        )}
        {duplicate.isError ? <Problem>Could not duplicate that roster: {errorMessage(duplicate.error)}</Problem> : null}
        {copyPlayed.isError ? <Problem>Could not copy that army: {errorMessage(copyPlayed.error)}</Problem> : null}
        {create.saveError ? <Problem>{create.saveError}</Problem> : null}

        <div className={updatingClass(updating)}>
          {saved ? (
            <SavedLists
              signedIn={Boolean(me)}
              path={path}
              factions={factions}
              dispositionName={(id) => references?.dispositions.find((disposition) => disposition.id === id)?.name}
              duplicating={duplicate.isPending ? duplicate.variables : null}
              copying={copyPlayed.isPending ? copyPlayed.variables : null}
              onDuplicate={(entry) => duplicate.mutate(entry)}
              onCopy={(army) => copyPlayed.mutate(army)}
            />
          ) : discover ? (
            <DiscoverResults
              search={address}
              factions={factions}
              dispositionName={(id) => references?.dispositions.find((disposition) => disposition.id === id)?.name}
              community={result}
              battles={playedResult}
              tournament={tournament}
              ranked={trendingRows}
              duplicating={duplicate.isPending ? duplicate.variables : null}
              copying={copyPlayed.isPending ? copyPlayed.variables : null}
              onDuplicate={(entry) => (another ? another() : duplicate.mutate(entry))}
              onCopy={(army) => (another ? another() : copyPlayed.mutate(army))}
              beforeImport={another}
            />
          ) : played ? (
            <PlayedArmies
              result={playedResult}
              factions={factions}
              filtered={active > 0}
              copying={copyPlayed.isPending ? copyPlayed.variables : null}
              onCopy={(army) => (another ? another() : copyPlayed.mutate(army))}
            />
          ) : (
            <section>
              <SectionHeading
                title={view === 'friends' ? "Friends' public rosters" : 'Public rosters'}
                count={total ?? undefined}
                className="mb-1"
              />
              <p className="text-xs text-dim">
                {view === 'friends'
                  ? 'Rosters your friends made public, to open or duplicate as your own.'
                  : 'Rosters players made public, to open or duplicate as your own.'}
              </p>
              <div className="mt-3 space-y-3">
                {signedOutFriends ? (
                  <PageState
                    headingLevel={2}
                    title="See what your friends are building"
                    explanation="With a free account, your friends' public rosters appear here, ready to open or duplicate."
                    icon={Users}
                    action={
                      <div className="flex flex-wrap justify-center gap-2">
                        <Link to="/sign-in" search={{ next: path, join: true }} className={buttonClass()}>
                          Create an account
                        </Link>
                        <Link to="/sign-in" search={{ next: path }} className={buttonClass({ variant: 'ghost' })}>
                          I already have an account
                        </Link>
                      </div>
                    }
                  />
                ) : result.isError && !shown.length ? (
                  <PageState
                    headingLevel={2}
                    title="Could not load rosters"
                    explanation={`The ${listed} could not be loaded. Try again.`}
                    action={
                      <Button variant="outline" onClick={() => void result.refetch()} disabled={result.isFetching}>
                        Try again
                      </Button>
                    }
                  />
                ) : result.isPending ? (
                  <div aria-busy="true" className={BLED_ROWS}>
                    <output className="sr-only">Loading {listed}…</output>
                    <DiscoveredRosterSkeleton />
                  </div>
                ) : shown.length || result.hasNextPage ? (
                  <>
                    {shown.length ? null : <NoFilterMatches>None of the rosters searched so far match.</NoFilterMatches>}
                    {shown.length ? (
                      <div className={BLED_ROWS}>
                        {shown.map((entry) => (
                          <DiscoveredRoster
                            key={entry.roster.id}
                            entry={entry}
                            faction={shownFactions.factionOf(entry.roster.catalogueId)}
                            duplicating={duplicate.isPending && duplicate.variables?.roster.id === entry.roster.id}
                            onDuplicate={another ?? (() => duplicate.mutate(entry))}
                            disabled={duplicate.isPending}
                          />
                        ))}
                      </div>
                    ) : null}
                    {result.hasNextPage ? (
                      <Button variant="outline" disabled={result.isFetchingNextPage} onClick={() => void result.fetchNextPage()}>
                        {result.isFetchingNextPage ? 'Loading…' : 'Show more rosters'}
                      </Button>
                    ) : null}
                  </>
                ) : active ? (
                  <NoFilterMatches>No {listed} match these filters</NoFilterMatches>
                ) : view === 'friends' ? (
                  <div data-friends-empty>
                    <PageState
                      headingLevel={2}
                      title="No friends' rosters yet."
                      explanation="Rosters your friends make public appear here."
                      icon={Users}
                      action={
                        <Link to="/friends" className={buttonClass({ variant: 'outline' })}>
                          <Users /> Your friends
                        </Link>
                      }
                    />
                  </div>
                ) : (
                  <PageState
                    headingLevel={2}
                    title={me ? 'No other public rosters yet.' : 'No public rosters yet.'}
                    explanation={
                      me
                        ? "Other players' public rosters appear here; your own are under Mine."
                        : 'Players list a roster here by choosing Public in its roster setup.'
                    }
                    icon={ScrollText}
                  />
                )}
              </div>
            </section>
          )}
        </div>
      </PageContent>
      {account.prompt}
      <UnitLikeDialog
        open={refining !== null}
        onOpenChange={(open) => {
          if (!open) setRefining(null)
        }}
        books={chosenFactions.map((faction) => ({
          catalogueId: faction.id,
          name: faction.displayName,
          // An allied unit prices only within its own army, so its loadout cannot be built here.
          units: listedUnits.filter((unit) => unit.catalogueId === faction.id && !unit.alliedFaction),
        }))}
        offered={listedUnits}
        detachmentsOf={detachmentsOf}
        counting={discover ? discoverCountsFilter(search, factions) : undefined}
        initial={refining ?? ''}
        onFind={(value) => {
          const unit = facets.unit ?? { in: [], out: [] }
          // A loadout takes the place of the value it refines; a datasheet not chosen yet is chosen with it.
          const swap = (values: string[]) => [...new Set(values.map((held) => (held === refining ? value : held)))]
          const placed = unit.in.includes(refining ?? '') || unit.out.includes(refining ?? '')
          choose({
            ...search,
            unit: facetText(
              placed ? { ...unit, in: swap(unit.in), out: swap(unit.out) } : { ...unit, in: [...new Set([...unit.in, value])] },
            ),
          })
        }}
      />
    </main>
  )
}

type DiscoverRow = { key: string; at: number; activity?: RosterActivity } & (
  | { source: 'community'; entry: Discovered }
  | { source: 'played'; army: PlayedArmy }
  | { source: 'tournament'; list: WinningList }
)

function wrapDiscoverRows(rows: readonly DiscoverRow[], content: ReactNode) {
  const keys = rows.flatMap(({ activity }) => (activity ? [activity.key] : [])).slice(0, ROSTER_ACTIVITY_BATCH_SIZE)
  return <LiveRosterActivity keys={keys}>{content}</LiveRosterActivity>
}

function DiscoverResults({
  search,
  factions,
  dispositionName,
  community,
  battles,
  tournament,
  ranked,
  duplicating,
  copying,
  onDuplicate,
  onCopy,
  beforeImport,
}: {
  search: DiscoverSearch
  factions: IndexedFactions
  dispositionName: (id: string) => string | undefined
  community: ReturnType<typeof useInfiniteQuery<DiscoveredPage>>
  battles: ReturnType<typeof useInfiniteQuery<QueryData<typeof playedArmiesQuery>>>
  tournament: ReturnType<typeof useInfiniteQuery<QueryData<typeof discoveredTournamentListsQuery>>>
  ranked: ReturnType<typeof useInfiniteQuery<QueryData<typeof trendingRostersQuery>>>
  duplicating: Discovered | null
  copying: PlayedArmy | null
  onDuplicate: (entry: Discovered) => void
  onCopy: (army: PlayedArmy) => void
  beforeImport?: () => void
}) {
  const navigate = useNavigate()
  const sources = discoverSources(search)
  const trending = search.order === 'trending'
  const open = (list: DiscoverList) => {
    posthog.capture('roster_discovery_opened', { source: list.source, order: trending ? 'trending' : 'recent' })
    void recordDiscoveryOpen({ data: list }).catch(() => undefined)
  }
  const importing = useMutation({
    mutationFn: async (list: WinningList) =>
      openWinningImport(navigate, list, (await winningList({ data: { id: list.id } })).text, { ...search, view: 'discover' }),
  })
  const communityPages = sources.community ? (community.data?.pages ?? []) : []
  const battlePages = sources.played ? (battles.data?.pages ?? []) : []
  const tournamentPages = sources.tournament ? (tournament.data?.pages ?? []) : []
  const communityBefore = communityPages.at(-1)?.nextCursor?.at ?? -Infinity
  const battleBefore = battlePages.at(-1)?.nextCursor?.at ?? -Infinity
  const tournamentCursor = tournamentPages.at(-1)?.nextCursor
  const tournamentBefore = tournamentCursor ? Date.parse(tournamentCursor.date) : -Infinity
  const before = Math.max(communityBefore, battleBefore, tournamentBefore)
  const rows: DiscoverRow[] = [
    ...communityPages.flatMap((page) =>
      page.rosters.map((entry): DiscoverRow => ({
        source: 'community',
        key: `community:${entry.roster.id}`,
        at: entry.roster.updatedAt,
        activity: entry.activity,
        entry,
      })),
    ),
    ...battlePages.flatMap((page) =>
      page.armies.map((army): DiscoverRow => ({
        source: 'played',
        key: `played:${army.battle}:${army.player.id}`,
        at: army.activityAt,
        activity: army.activity,
        army,
      })),
    ),
    ...tournamentPages.flatMap((page) =>
      page.lists.map((list): DiscoverRow => ({
        source: 'tournament',
        key: `tournament:${list.id}`,
        at: Date.parse(list.event.date),
        activity: list.activity,
        list,
      })),
    ),
  ]
  const rankedRows = trending ? (ranked.data?.pages.flatMap((page) => page.rows) ?? []) : []
  const rankFirst = trending && (ranked.isPending || ranked.hasNextPage)
  // Finish reading the ranked pages before appending unranked rows, so new pages cannot insert ahead of them.
  // Wait for any pages that could still insert rows at or above the newest unread time.
  const visible = rankFirst
    ? rankedRows
    : [...rankedRows, ...rows.filter((row) => row.at > before).sort((left, right) => right.at - left.at)]
  const merged = uniqueBy(visible, (row) => row.key)
  const rowFactions = useListFactions(
    { factions },
    merged.map((row) => (row.source === 'community' ? row.entry.roster : row.source === 'played' ? row.army : row.list).catalogueId),
  )
  const pending = rankFirst
    ? ranked.isPending
    : (sources.community && community.isPending) || (sources.played && battles.isPending) || (sources.tournament && tournament.isPending)
  const fetching = rankFirst
    ? ranked.isFetching
    : (sources.community && community.isFetching) || (sources.played && battles.isFetching) || (sources.tournament && tournament.isFetching)
  // Rows still showing the last filters' results hold their place until the new ones arrive, so they load no more. A feed
  // these filters leave out never fetches again and keeps its last results as a placeholder, so only the feeds read count.
  const updating = [sources.community && community, sources.played && battles, sources.tournament && tournament, trending && ranked].some(
    (query) => query && query.isPlaceholderData,
  )
  const canFetch = !updating && (rankFirst ? ranked.hasNextPage : before !== -Infinity)
  // Continue the source with the newest unread activity. A sparse page still advances its cursor.
  const next = rankFirst ? ranked : before === communityBefore ? community : before === battleBefore ? battles : tournament
  const loadMore = () => void next.fetchNextPage({ cancelRefetch: false })
  // The feeds merge by date, so a new answer can show only its newest few rows until each feed reads further. The rows on
  // screen stay until the new ones fill a screen, or are all there are, so the list never shrinks to a row and regrows.
  const filled = !pending && !updating && (merged.length >= SCREEN_ROWS || !canFetch)
  const mergedKey = merged.map((row) => row.key).join(' ')
  const [held, setHeld] = useState({ key: '', rows: [] as DiscoverRow[] })
  if (filled && held.key !== mergedKey) setHeld({ key: mergedKey, rows: merged })
  const ordered = filled ? merged : held.rows
  const filling = !filled && !pending && !updating && canFetch && !fetching && !next.isFetchNextPageError
  useEffect(() => {
    if (filling) void next.fetchNextPage({ cancelRefetch: false })
  }, [filling, next])
  const results = useRef<HTMLElement>(null)
  const scroll = useDiscoverReloadScroll({
    container: results,
    rows: ordered,
    pending,
    fetching,
    canFetch: canFetch && !next.isFetchNextPageError,
    loadMore,
  })
  const checking = !rankFirst && tournamentPages.some((page) => page.checking)
  const failures = [
    { label: 'trending lists', enabled: trending, query: ranked },
    { label: 'community rosters', enabled: !rankFirst && sources.community, query: community },
    { label: 'battles', enabled: !rankFirst && sources.played, query: battles },
    { label: 'tournament lists', enabled: !rankFirst && sources.tournament, query: tournament },
  ].filter(({ enabled, query }) => enabled && query.isError && !query.isFetchNextPageError)

  return (
    <section ref={results} data-onboarding="discover-results" className="space-y-3">
      <SectionHeading title={trending ? 'Trending' : 'Recent activity'} />
      <p className="text-xs text-dim">Copies and opens in the last {ROSTER_ENGAGEMENT_DAYS} days.</p>
      {failures.map(({ label, query }) => (
        <div key={label} className="flex items-center gap-3">
          <Problem>Could not load {label}.</Problem>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ))}
      {importing.isError ? <Problem>Could not open that list: {errorMessage(importing.error)}</Problem> : null}
      {pending || (!filled && !ordered.length && !next.isFetchNextPageError) ? (
        <div aria-busy="true" className={BLED_ROWS}>
          <output className="sr-only">Loading lists…</output>
          <DiscoveredRosterSkeleton />
        </div>
      ) : ordered.length ? (
        <VirtualRosterRows
          rows={ordered}
          rowKey={(row) => row.key}
          wrap={wrapDiscoverRows}
          restoreIndex={scroll.restoreIndex}
          onRestored={scroll.finishRestore}
        >
          {(row) => {
            switch (row.source) {
              case 'community':
                return (
                  <DiscoveredRoster
                    entry={row.entry}
                    faction={rowFactions.factionOf(row.entry.roster.catalogueId)}
                    duplicating={duplicating?.roster.id === row.entry.roster.id}
                    disabled={duplicating !== null}
                    onDuplicate={() => onDuplicate(row.entry)}
                    onOpen={() => open({ source: 'community', id: row.entry.roster.id })}
                    showSource
                    activity={row.activity}
                  />
                )
              case 'played':
                return (
                  <PlayedArmyRow
                    army={row.army}
                    faction={rowFactions.factionOf(row.army.catalogueId)}
                    copying={copying}
                    onCopy={() => onCopy(row.army)}
                    onOpen={() => open({ source: 'played', id: row.army.battle, playerId: row.army.player.id })}
                    showSource
                    activity={row.activity}
                  />
                )
              case 'tournament':
                return (
                  <WinningListCard
                    list={row.list}
                    faction={rowFactions.factionOf(row.list.catalogueId)}
                    dispositionName={row.list.disposition ? dispositionName(row.list.disposition) : undefined}
                    opening={importing.isPending && importing.variables.id === row.list.id}
                    disabled={importing.isPending}
                    onImport={() => (beforeImport ? beforeImport() : importing.mutate(row.list))}
                    discoverySearch={search}
                    onOpen={() => open({ source: 'tournament', id: row.list.id })}
                    activity={row.activity}
                  />
                )
            }
          }}
        </VirtualRosterRows>
      ) : !canFetch && !checking && !failures.length ? (
        <NoFilterMatches>No lists match these filters</NoFilterMatches>
      ) : null}
      {/* A read that failed offers a retry whether or not the screen filled, so an empty page never waits on it forever. */}
      {canFetch && next.isFetchNextPageError ? (
        <Button variant="outline" onClick={loadMore}>
          Retry loading more lists
        </Button>
      ) : filled && canFetch ? (
        <MoreLists loading={fetching} onLoad={loadMore} first={!ordered.length} />
      ) : null}
      {checking ? <output className="block text-xs text-dim">Checking tournament lists…</output> : null}
      {sources.tournament ? (
        <p className="text-xs text-dim">
          Tournament list sources: <TournamentListSources />.
        </p>
      ) : null}
    </section>
  )
}

const SAVED_SOURCE: Record<DiscoverList['source'], { label: string; gone: string }> = {
  community: { label: 'Community', gone: 'Its owner made it private or deleted it.' },
  played: { label: 'Battle', gone: 'Its battle is no longer shown publicly.' },
  tournament: { label: 'Tournament list', gone: 'It has left the tournament lists.' },
}

/**
 * Keeps keyboard focus in Saved when the row that held it goes, as a removed list's does: on the row that took its
 * place, else the one above, else the section's heading. A removal disables its button first, which drops focus to the
 * page, so the row is remembered from the last focus inside the list.
 *
 * The row is remembered by its key, not by how many rows there were: with more lists than one page holds, the refetch
 * after a removal fills the page back up, so the count stays the same while the row is gone.
 */
function useFocusAfterRemoval(section: RefObject<HTMLElement | null>, list: RefObject<HTMLDivElement | null>, keys: readonly string[]) {
  const last = useRef<{ key: string; index: number } | null>(null)
  const shown = useRef(keys)
  useEffect(() => {
    shown.current = keys
  }, [keys])
  useEffect(() => {
    const element = section.current
    if (!element) return
    const remember = (event: FocusEvent) => {
      const rows = list.current
      const row = rows && event.target instanceof Element ? event.target.closest('article') : null
      const index = rows && row?.parentElement === rows ? [...rows.children].indexOf(row) : -1
      const key = shown.current[index]
      last.current = key === undefined ? null : { key, index }
    }
    // Focus that moves elsewhere on purpose is the player's own, so it is never pulled back.
    const forget = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && !element.contains(event.relatedTarget)) last.current = null
    }
    element.addEventListener('focusin', remember)
    element.addEventListener('focusout', forget)
    return () => {
      element.removeEventListener('focusin', remember)
      element.removeEventListener('focusout', forget)
    }
  }, [section, list])
  useEffect(() => {
    const removed = last.current
    if (!removed || keys.includes(removed.key)) return
    last.current = null
    const active = document.activeElement
    if (active && active !== document.body && document.contains(active)) return
    const rows = list.current?.children ?? []
    const next = rows[Math.min(removed.index, rows.length - 1)]?.querySelector<HTMLElement>('a[href], button:not(:disabled)')
    const heading = section.current?.querySelector<HTMLElement>('h2')
    if (!next && heading) heading.tabIndex = -1
    const target = next ?? heading
    target?.focus()
  }, [keys, section, list])
}

/**
 * The lists a player saved from Discover, newest save first, each drawn as Discover draws its source and read as that
 * source shows it now. One its source no longer shows them stays as a row they can remove, so they can see it went.
 */
function SavedLists({
  signedIn,
  path,
  factions,
  dispositionName,
  duplicating,
  copying,
  onDuplicate,
  onCopy,
}: {
  signedIn: boolean
  path: string
  factions: IndexedFactions
  dispositionName: (id: string) => string | undefined
  duplicating: Discovered | null
  copying: PlayedArmy | null
  onDuplicate: (entry: Discovered) => void
  onCopy: (army: PlayedArmy) => void
}) {
  const navigate = useNavigate()
  const result = useInfiniteQuery({ ...savedListsQuery(), enabled: signedIn })
  const { remove, pendingKey } = useSavedLists(signedIn)
  const rows = result.data?.pages.flatMap((page) => page.rows) ?? []
  const rowFactions = useListFactions(
    { factions },
    rows.flatMap((row) =>
      row.source === 'community'
        ? [row.entry.roster.catalogueId]
        : row.source === 'played'
          ? [row.army.catalogueId]
          : row.source === 'tournament'
            ? [row.list.catalogueId]
            : [],
    ),
  )
  const open = () => posthog.capture('roster_discovery_opened', { source: 'saved' })
  const importing = useMutation({
    mutationFn: async (list: WinningList) =>
      openWinningImport(navigate, list, (await winningList({ data: { id: list.id } })).text, { view: 'saved' }),
  })
  const sectionRef = useRef<HTMLElement>(null)
  const rowsRef = useRef<HTMLDivElement>(null)
  useFocusAfterRemoval(
    sectionRef,
    rowsRef,
    rows.map((row) => row.key),
  )
  return (
    // Saved can list unlisted rosters' links, which grant read access, so replay and autocapture leave it out; opens
    // still send their own event.
    <section ref={sectionRef} className="ph-no-capture space-y-3">
      <div>
        <SectionHeading title="Saved" className="mb-1" />
        <p className="text-xs text-dim">
          Lists you saved, as their owners keep them now. Saving makes no copy; duplicate one to change it.
        </p>
      </div>
      {importing.isError ? <Problem>Could not open that list: {errorMessage(importing.error)}</Problem> : null}
      {!signedIn ? (
        <PageState
          headingLevel={2}
          title="Keep lists to come back to"
          explanation="With a free account, the lists you save from Discover appear here without filling your own rosters."
          icon={Bookmark}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link to="/sign-in" search={{ next: path, join: true }} className={buttonClass()}>
                Create an account
              </Link>
              <Link to="/sign-in" search={{ next: path }} className={buttonClass({ variant: 'ghost' })}>
                I already have an account
              </Link>
            </div>
          }
        />
      ) : result.isError && !rows.length ? (
        <PageState
          headingLevel={2}
          title="Could not load saved lists"
          explanation="Your saved lists could not be loaded. Try again."
          action={
            <Button variant="outline" onClick={() => void result.refetch()} disabled={result.isFetching}>
              Try again
            </Button>
          }
        />
      ) : result.isPending ? (
        <div aria-busy="true" className={BLED_ROWS}>
          <output className="sr-only">Loading saved lists…</output>
          <DiscoveredRosterSkeleton />
        </div>
      ) : rows.length ? (
        <>
          <div ref={rowsRef} className={BLED_ROWS}>
            {rows.map((row) => {
              switch (row.source) {
                case 'community':
                  return (
                    <DiscoveredRoster
                      key={row.key}
                      entry={row.entry}
                      faction={rowFactions.factionOf(row.entry.roster.catalogueId)}
                      duplicating={duplicating?.roster.id === row.entry.roster.id}
                      disabled={duplicating !== null}
                      onDuplicate={() => onDuplicate(row.entry)}
                      onOpen={open}
                      showSource
                      activity={null}
                    />
                  )
                case 'played':
                  return (
                    <PlayedArmyRow
                      key={row.key}
                      army={row.army}
                      faction={rowFactions.factionOf(row.army.catalogueId)}
                      copying={copying}
                      onCopy={() => onCopy(row.army)}
                      onOpen={open}
                      showSource
                      activity={null}
                    />
                  )
                case 'tournament':
                  return (
                    <WinningListCard
                      key={row.key}
                      list={row.list}
                      faction={rowFactions.factionOf(row.list.catalogueId)}
                      dispositionName={row.list.disposition ? dispositionName(row.list.disposition) : undefined}
                      opening={importing.isPending && importing.variables.id === row.list.id}
                      disabled={importing.isPending}
                      onImport={() => importing.mutate(row.list)}
                      discoverySearch={{}}
                      fromSaved
                      onOpen={open}
                      activity={null}
                    />
                  )
                case 'unavailable': {
                  const source = SAVED_SOURCE[row.saved.source]
                  return (
                    <article key={row.key} data-saved-unavailable className={ROSTER_ROW} style={rosterCardStyle()}>
                      <div className={ROSTER_ROW_LINK}>
                        <p className="font-semibold text-dim">No longer available</p>
                      </div>
                      <div className={ROSTER_ROW_FOOT}>
                        <span className="chip shrink-0">{source.label}</span>
                        <span className="min-w-0">{source.gone}</span>
                        <span className={ROSTER_ROW_ACTIONS}>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={pendingKey === row.key}
                            onClick={() => remove(row.saved)}
                            aria-label="Remove this list from Saved"
                          >
                            <X /> Remove
                          </Button>
                        </span>
                      </div>
                    </article>
                  )
                }
              }
            })}
          </div>
          {result.isFetchNextPageError ? <Problem>Could not load more saved lists: {errorMessage(result.error)}</Problem> : null}
          {result.hasNextPage ? (
            <Button variant="outline" disabled={result.isFetchingNextPage} onClick={() => void result.fetchNextPage()}>
              {result.isFetchingNextPage
                ? 'Loading…'
                : result.isFetchNextPageError
                  ? 'Retry loading more saved lists'
                  : 'Show more saved lists'}
            </Button>
          ) : null}
        </>
      ) : (
        <PageState
          headingLevel={2}
          title="No saved lists yet."
          explanation="Press Save on a list in Discover to keep it here without making a copy."
          icon={Bookmark}
          action={
            <Link to="/rosters" search={{ view: 'discover' }} className={buttonClass({ variant: 'outline' })}>
              Discover lists
            </Link>
          }
        />
      )}
    </section>
  )
}

/**
 * Armies as their finished battles fielded them, under the rules version recorded then.
 *
 * A card opens the frozen army in its battle, which copying never changes; the points and
 * legality beside it are today's answer for that rules version, which a copy starts from.
 */
function PlayedArmies({
  result,
  factions,
  filtered,
  copying,
  onCopy,
}: {
  result: ReturnType<typeof useInfiniteQuery<QueryData<typeof playedArmiesQuery>>>
  factions: IndexedFactions
  filtered: boolean
  copying: PlayedArmy | null
  onCopy: (army: PlayedArmy) => void
}) {
  const armies = result.data?.pages.flatMap((page) => page.armies) ?? []
  const armyFactions = useListFactions(
    { factions },
    armies.map((army) => army.catalogueId),
  )
  return (
    <section>
      <SectionHeading title="Played armies" className="mb-1" />
      <p className="text-xs text-dim">
        Armies from finished battles every player keeps public, as they were fielded. Points and legality are checked against today’s data
        for the rules version each was played under.
      </p>
      <div className="mt-3 space-y-3">
        {result.isError && !armies.length ? (
          <PageState
            headingLevel={2}
            title="Could not load played armies"
            explanation="The played armies could not be loaded. Try again."
            action={
              <Button variant="outline" onClick={() => void result.refetch()} disabled={result.isFetching}>
                Try again
              </Button>
            }
          />
        ) : result.isPending ? (
          <div aria-busy="true" className={BLED_ROWS}>
            <output className="sr-only">Loading played armies…</output>
            <DiscoveredRosterSkeleton />
          </div>
        ) : armies.length || result.hasNextPage ? (
          <>
            {armies.length ? null : <NoFilterMatches>None of the battles searched so far match.</NoFilterMatches>}
            <div className={`${BLED_ROWS} empty:hidden`}>
              {armies.map((army) => (
                <PlayedArmyRow
                  key={`${army.battle}:${army.player.id}`}
                  army={army}
                  faction={armyFactions.factionOf(army.catalogueId)}
                  copying={copying}
                  onCopy={() => onCopy(army)}
                />
              ))}
            </div>
            {result.hasNextPage ? (
              <Button variant="outline" disabled={result.isFetchingNextPage} onClick={() => void result.fetchNextPage()}>
                {result.isFetchingNextPage ? 'Loading…' : armies.length ? 'Show more armies' : 'Search older battles'}
              </Button>
            ) : null}
          </>
        ) : filtered ? (
          <NoFilterMatches>No played armies match these filters</NoFilterMatches>
        ) : (
          <PageState
            headingLevel={2}
            title="No played armies yet."
            explanation="Armies appear here once a battle every player keeps public has finished."
            icon={Swords}
          />
        )}
      </div>
    </section>
  )
}

function PlayedArmyRow({
  army,
  faction: indexed,
  copying,
  onCopy,
  onOpen,
  showSource = false,
  activity,
}: {
  army: PlayedArmy
  faction?: IndexedFactions[number]
  copying: PlayedArmy | null
  onCopy: () => void
  onOpen?: () => void
  showSource?: boolean
  /** Null leaves the counts out, for a row shown outside Discover's feed. */
  activity?: RosterActivity | null
}) {
  // Frozen armies keep the status their rules version had when they were fielded.
  const faction = indexed && {
    ...indexed,
    edition:
      indexed.edition && army.edition ? { ...indexed.edition, name: army.edition.name, status: army.edition.status } : indexed.edition,
  }
  return (
    <article data-played-army={army.name} className={ROSTER_ROW} style={rosterCardStyle(faction || undefined)}>
      <Link to="/rosters/$id" params={{ id: army.player.id }} search={{ battle: army.battle }} className={ROSTER_ROW_LINK} onClick={onOpen}>
        <RosterSummary
          roster={{ ...army, updatedAt: army.playedAt }}
          faction={faction}
          points={army.points}
          problem={army.problem}
          showLock={false}
          showLegality
          dateLabel="played"
        />
      </Link>
      <PlayedOutcome outcome={army.outcome} token={army.battle} owner={army.player} showSource={showSource} activity={activity}>
        <SaveListToggle list={{ source: 'played', id: army.battle, playerId: army.player.id }} name={army.name} />
        <Button variant="ghost" size="sm" disabled={copying !== null} onClick={onCopy} aria-label={`Duplicate ${army.name}`}>
          <Copy /> {copying?.battle === army.battle && copying.player.id === army.player.id ? 'Duplicating…' : 'Duplicate'}
        </Button>
      </PlayedOutcome>
    </article>
  )
}

/** How the battle went for the army's side, drawn as its battle card draws it, with who played it, the way into the battle, and `children` beside it. */
function PlayedOutcome({
  outcome,
  token,
  owner,
  children,
  showSource,
  activity,
}: {
  outcome: PlayedArmy['outcome']
  token: string
  owner: PlayedArmy['player']
  children: ReactNode
  showSource: boolean
  activity?: RosterActivity | null
}) {
  const stage = battleOutcomeStage(outcome.result)
  return (
    <div data-played-outcome className={ROSTER_ROW_FOOT}>
      {showSource ? <span className="chip shrink-0">Battle</span> : null}
      <span className={`chip ${stage.tint}`}>{stage.name}</span>
      <span className="figure text-lg leading-none font-bold">
        <span className="text-side-a">{outcome.score}</span>
        <span className="px-1 text-sm text-faint">–</span>
        <span className="text-side-b">{outcome.opponentScore}</span>
      </span>
      {outcome.opponents.length ? (
        <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-dim">
          <span className="text-faint">vs</span>
          {outcome.opponents.map((faction) => (
            <span key={faction.slug} className="flex min-w-0 items-center gap-1.5">
              <FactionMark faction={faction} size="sm" />
              <span className="truncate">{faction.displayName}</span>
            </span>
          ))}
        </span>
      ) : null}
      <span className="min-w-0 truncate">
        {showSource ? 'Fielded by' : 'By'} <OwnerLink owner={owner} />
      </span>
      <span className={ROSTER_ROW_ACTIONS}>
        {/* Kept together, so Open battle stays beside Duplicate when a phone wraps the line. A phone shows only its icon,
            so the three buttons fit beside the counts, as a community card's two do. */}
        <span className="flex items-center gap-1">
          <Link
            to="/battles/$token"
            params={{ token }}
            className={buttonClass({ variant: 'ghost', size: 'sm' })}
            onClick={showSource ? () => posthog.capture('roster_discovery_battle_opened') : undefined}
          >
            <Eye /> <span className="max-sm:sr-only">Open battle</span>
          </Link>
          {children}
        </span>
        {showSource && activity !== null ? <RosterActivityCounts activity={activity} /> : null}
      </span>
    </div>
  )
}

function DiscoveredRoster({
  entry,
  faction,
  duplicating,
  disabled,
  onDuplicate,
  onOpen,
  showSource = false,
  activity,
}: {
  entry: Discovered
  faction?: IndexedFactions[number]
  duplicating: boolean
  disabled: boolean
  onDuplicate: () => void
  onOpen?: () => void
  showSource?: boolean
  /** Null leaves the counts out, for a row shown outside Discover's feed. */
  activity?: RosterActivity | null
}) {
  const { roster, owner } = entry
  const title = rosterTitle(roster, faction)
  return (
    <article data-discovered-roster={title} className={ROSTER_ROW} style={rosterCardStyle(faction)}>
      <Link to="/rosters/$id" params={{ id: roster.id }} className={ROSTER_ROW_LINK} onClick={onOpen}>
        <RosterSummary roster={roster} faction={faction} points={entry.points} problem={entry.problem} showLock={false} showLegality />
      </Link>
      <div className={ROSTER_ROW_FOOT}>
        {showSource ? <span className="chip shrink-0">Community</span> : null}
        {owner ? (
          <span className="min-w-0 truncate">
            {showSource ? 'Shared by' : 'By'} <OwnerLink owner={owner} />
          </span>
        ) : null}
        <span className={ROSTER_ROW_ACTIONS}>
          <SaveListToggle list={{ source: 'community', id: roster.id }} name={title} />
          <Button variant="ghost" size="sm" disabled={disabled} onClick={onDuplicate} aria-label={`Duplicate ${title}`}>
            <Copy /> {duplicating ? 'Duplicating…' : 'Duplicate'}
          </Button>
          {showSource && activity !== null ? <RosterActivityCounts activity={activity} /> : null}
        </span>
      </div>
    </article>
  )
}

/** Rows still to come, laid out as a roster row is, so the lists land where their placeholders stood. */
function DiscoveredRosterSkeleton() {
  return Array.from({ length: SCREEN_ROWS }, (_, index) => (
    <div key={index} className={ROSTER_ROW} style={rosterCardStyle()} aria-hidden>
      <div className={ROSTER_ROW_LINK}>
        <RosterSummarySkeleton />
      </div>
      <div className={ROSTER_ROW_FOOT}>
        <SkeletonText className="chip shrink-0">Tournament list</SkeletonText>
        <SkeletonText>Shared at an event by a player</SkeletonText>
        <SkeletonText>Fielded by a player</SkeletonText>
        <span className={ROSTER_ROW_ACTIONS}>
          <SkeletonText>
            <Button variant="ghost" size="sm" tabIndex={-1}>
              <Copy /> Duplicate
            </Button>
          </SkeletonText>
          <span className={`inline-flex text-xs ${ACTIVITY_COUNTS_SLOT}`}>
            <SkeletonText>
              <span className="w-19">0</span>
            </SkeletonText>
          </span>
        </span>
      </div>
    </div>
  ))
}

/** The lists still to load, as rows the feed asks for once they come within reach of the screen. */
function MoreLists({ loading, onLoad, first }: { loading: boolean; onLoad: () => void; first: boolean }) {
  const [rows, setRows] = useState<HTMLDivElement | null>(null)
  useLoadNear(rows, loading, onLoad)
  // A stale list reads as loading from the browser's first frame but never on the server's. Text that differs between the
  // two makes React draw every list again, which drops a press made meanwhile.
  const busy = useHydrated() && loading
  return (
    // Below loaded rows they are rows of the same stack, pulled up past the section's gap to meet the last card's rule.
    <div ref={setRows} aria-busy={busy} className={first ? BLED_ROWS : `-mt-[calc(0.75rem+1px)] ${BLED_ROWS}`}>
      <output className="sr-only">{busy ? 'Loading more lists…' : 'More lists to load'}</output>
      <DiscoveredRosterSkeleton />
    </div>
  )
}
