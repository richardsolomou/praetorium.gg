import { GuideHelp } from '../onboarding/GuideHelp'
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect, useMemo, useRef } from 'react'
import { Copy, ExternalLink, Trophy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { type Facet, facetText } from '../../../core/listFilter'
import { listFamilyId } from '../../../core/catalogueEdition'
import { byId, uniqueBy } from '../../../core/collections'
import { ROSTER_SEARCH_MAX_LENGTH } from '../../../core/rosterDiscovery'
import { PageContent, PageHeader } from '../../components/Page'
import { PageState } from '../../components/PageState'
import { Problem } from '../../components/Problem'
import { ungrouped } from '../../components/SearchableSelect'
import { countedDimension, FilterBar, type FilterDimension, updatingClass } from '../../components/FilterBar'
import { NoFilterMatches } from '../../components/NoFilterMatches'
import { useFavouriteFactions } from '../../favouriteFactions'
import { winningList } from '../../functions'
import { factionIndexQuery, gameReferencesQuery, meQuery, type QueryData, tournamentListsQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { facetsOf, periodSearch } from '../../searchParams'
import { countLabel, placingLabel } from '../../text'
import { useClientValue } from '../../useClientValue'
import { EVENT_SIZE_BANDS, MAX_TOURNAMENT_PLACING } from '../../../core/tournamentDiscovery'
import { VirtualRosterRows } from './VirtualRosterRows'
import { RosterActivityCounts } from './RosterActivityCounts'
import type { RosterActivity } from '../../../core/rosterTrending'
import { useAccountPrompt } from './AccountPrompt'
import { factionSelectGroups } from './builder/factions'
import { CreateRoster } from './CreateRoster'
import { factionFamilies } from '../../../core/factionFamilies'
import { peekGuestDraft } from './guestDraft'
import { useNewRoster } from './newRoster'
import { RosterImport } from './RosterImport'
import {
  ROSTER_ROW,
  rosterCardStyle,
  ROSTER_ROW_ACTIONS,
  ROSTER_ROW_FOOT,
  ROSTER_ROW_LINK,
  RosterSummary,
  rosterTitle,
  type RosterSummaryFaction,
} from './RosterSummary'
import { SectionHeading } from '../../components/SectionHeading'
import { RosterViews } from './RosterViews'
import { TournamentListSources } from './TournamentListSources'
import { openWinningImport } from './winningListImport'
import type { DiscoverSearch, WinningSearch } from './rosterSearch'
import { WINNING_FACETS } from '../../../core/winningListCounts'
import { NO_MATCHES_BESIDE_FILTERS } from './RosterFilters'
import { SaveListToggle } from './SaveListToggle'
import { warmOfflineFallbacks } from '../../offline/background'
import { useDiscoverReloadScroll } from './discoverScroll'
import { holdsTournamentLists, holdTournamentLists, releaseTournamentLists } from './heldTournamentLists'
import { MoreLists } from './DiscoveredRosterSkeleton'
import { MostTaken } from './MostTaken'
import { sharesByFaction, showsShares, tournamentShares } from './tournamentShares'

export type WinningList = NonNullable<QueryData<typeof tournamentListsQuery>['lists']>[number]

export const PLACING_GROUPS = ungrouped(
  Array.from({ length: MAX_TOURNAMENT_PLACING }, (_, index) => ({ label: placingLabel(index + 1), value: String(index + 1) })),
)
export const PLAYERS_GROUPS = ungrouped(EVENT_SIZE_BANDS.map(({ value, label }) => ({ value, label })))
const LEGALITY_GROUPS = ungrouped([
  { label: 'Legal today', value: 'legal' },
  { label: 'No longer legal', value: 'outdated' },
])

/** How long a press may wait to be drawn with its lists; past this it shows first, so it never seems missed. */
const DRAWN_TOGETHER_MS = 100

type FirstPage = QueryData<typeof tournamentListsQuery>
const NO_FACTIONS: NonNullable<QueryData<typeof factionIndexQuery>>['factions'] = []
const byLabel = new Intl.Collator().compare

/** The Detachments and units an answer offers, each wearing the emblem of the faction it belongs to. */
function tournamentChoices(first: FirstPage | undefined, factionGroups: ReturnType<typeof factionSelectGroups>) {
  const chosen = first?.asked?.faction?.in ?? []
  /** The faction a Detachment or unit belongs to or, where several do, the book they share a heading with. */
  const emblemOf = (every: readonly string[]) => {
    // Within one faction every choice would wear the same emblem, which tells none apart.
    if (chosen.length === 1) return undefined
    // Among the factions chosen it wears theirs, where one alone offers it.
    const own = every.filter((slug) => chosen.includes(slug))
    const offering = new Set(own.length ? own : every)
    const shelves = factionGroups.filter(({ items }) => items.some(({ value }) => offering.has(value)))
    if (offering.size === 1) return shelves[0]?.items.find(({ value }) => offering.has(value))?.faction
    return shelves.length === 1 ? shelves[0]!.items.find(({ label }) => label === shelves[0]!.label)?.faction : undefined
  }
  const named = (offered: readonly (readonly [value: string, label: string, by: readonly string[]])[] = []) =>
    offered
      .map(([value, label, by]) => ({ value, label, faction: emblemOf(by) }))
      .toSorted((left, right) => byLabel(left.label, right.label))
  return { detachmentChoices: named(first?.choices?.detachments), unitChoices: named(first?.choices?.units) }
}

/** Tournament lists that import into a roster with nothing to fix, legal today or not, each opening the import review. */
export function WinningListsPage({ search }: { search: WinningSearch }) {
  const navigate = useNavigate()
  const { data: me } = useQuery(meQuery())
  const factionIndex = useQuery(factionIndexQuery())
  const factions = factionIndex.data?.factions ?? NO_FACTIONS
  const { data: references } = useQuery(gameReferencesQuery())
  const { favourites } = useFavouriteFactions(Boolean(me))
  const result = useInfiniteQuery({ ...tournamentListsQuery(search), placeholderData: keepPreviousData })
  const facets = facetsOf(search, WINNING_FACETS)
  const pages = result.data?.pages ?? []
  const first = pages[0]
  // Pages start over where an import dropped the list the next one began after.
  const shown = uniqueBy(
    pages.flatMap((page) => page.lists ?? []),
    (list) => list.id,
  )
  const lists = first?.lists ? shown : null
  const total = first?.total ?? 0
  const checking = first?.checking ?? true
  const updating = result.isPlaceholderData

  // Kept between draws, as hundreds of choices take a phone longer to name and sort than the page takes to draw them.
  const factionGroups = useMemo(() => {
    const families = factionFamilies(factions)
    return factionSelectGroups(
      families.map((faction) => ({ ...faction, id: faction.slug })),
      new Set(families.filter((faction) => favourites.has(faction.id)).map((faction) => faction.slug)),
    )
  }, [factions, favourites])
  const { detachmentChoices, unitChoices } = useMemo(() => tournamentChoices(first, factionGroups), [first, factionGroups])
  // While a new answer is on its way, the last one is read under the filters it was counted for.
  const counted = first?.asked ?? facets
  const dimensions: FilterDimension[] = [
    { key: 'faction', label: 'Faction', groups: factionGroups, pinned: true },
    {
      key: 'detachment',
      label: 'Detachment',
      pinned: true,
      multiple: true,
      groups: ungrouped(detachmentChoices),
    },
    { key: 'unit', label: 'Unit', pinned: true, multiple: true, groups: ungrouped(unitChoices) },
    { key: 'placing', label: 'Placing', pinned: true, groups: PLACING_GROUPS },
    { key: 'players', label: 'Event size', pinned: true, groups: PLAYERS_GROUPS },
    { key: 'legality', label: 'Legality', pinned: true, groups: LEGALITY_GROUPS },
    {
      key: 'disposition',
      label: 'Force disposition',
      groups: ungrouped((references?.dispositions ?? []).map((disposition) => ({ label: disposition.name, value: disposition.id }))),
    },
  ]
  const countedUnder = (tally: NonNullable<typeof first>['tally']) =>
    dimensions.map((dimension) => {
      const key = dimension.key as (typeof WINNING_FACETS)[number]
      return countedDimension(
        dimension,
        tally?.counts[key],
        NO_MATCHES_BESIDE_FILTERS,
        showsShares(key, counted.faction)
          ? tournamentShares(tally?.totals[key])
          : // Choosing one Detachment changes what the others are counted among, so then only the numbers are said.
            key === 'detachment' && tally?.offering
            ? sharesByFaction(tally.offering)
            : undefined,
      )
    })
  const choices = countedUnder(first?.tally)
  const active = Object.values(search).some(Boolean)
  const queryClient = useQueryClient()
  // The choice still waiting for its lists, which a press made meanwhile adds to.
  const waiting = useRef<WinningSearch | null>(null)
  useEffect(() => () => void (waiting.current = null), [])
  const asked = () => waiting.current ?? search
  const choose = async (next: WinningSearch) => {
    waiting.current = next
    // This device answers in a moment, so a choice and its lists are drawn once, together, unless it is busy. The server
    // takes longer, so a choice it answers shows at once.
    if (holdsTournamentLists())
      await Promise.race([
        queryClient.infiniteQuery(tournamentListsQuery(next)).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, DRAWN_TOGETHER_MS)),
      ])
    if (waiting.current !== next) return
    waiting.current = null
    void navigate({ to: '/rosters', search: { view: 'tournament-lists', ...next }, replace: true, resetScroll: false })
  }
  const chooseFacet = (key: string, facet: Facet | undefined) => void choose({ ...asked(), [key]: facetText(facet) })

  // Once the page is up and idle, this device loads every list and answers the filters itself. What is on screen stays.
  const router = useRouter()
  const index = factionIndex.data
  const complete = Boolean(first && !first.checking)
  useEffect(() => {
    if (!index || !complete) return
    const cancel = warmOfflineFallbacks(router, () =>
      holdTournamentLists(index, () => void queryClient.invalidateQueries({ queryKey: ['tournament-lists'] })),
    )
    return () => {
      cancel()
      releaseTournamentLists()
    }
  }, [index, complete, router, queryClient])

  const factionById = byId(factions)
  const canFetch = result.hasNextPage && !updating
  const loadMore = () => void result.fetchNextPage({ cancelRefetch: false })
  const results = useRef<HTMLElement>(null)
  const scroll = useDiscoverReloadScroll({
    container: results,
    rows: shown.map((list) => ({ key: list.id })),
    pending: result.isPending,
    fetching: result.isFetching,
    canFetch: canFetch && !result.isFetchNextPageError,
    loadMore,
  })
  const create = useNewRoster()
  const draft = useClientValue(peekGuestDraft, null)
  const account = useAccountPrompt()
  const another = !me && draft ? () => account.ask('another-roster') : undefined
  const open = useMutation({
    mutationFn: async (list: WinningList) => openWinningImport(navigate, list, (await winningList({ data: { id: list.id } })).text, search),
  })

  return (
    <main className="w-full">
      <PageHeader
        title="Rosters"
        introduction
        description="Build, import, organize, and share your armies, or find one your friends and other players made public."
        help={<GuideHelp task="discover-lists">Discover guide</GuideHelp>}
        actions={
          <>
            <RosterImport onImport={me ? undefined : create.keepImported} blocked={another} />
            <CreateRoster factionOptions={factions} blocked={another} />
          </>
        }
      >
        <RosterViews view="tournament-lists" />
      </PageHeader>
      <PageContent className="space-y-6">
        <div className="space-y-2">
          <FilterBar
            scope="rosters:winning"
            onboarding="discover-filters"
            label="List"
            query={search.q ?? ''}
            onQuery={(next) => void choose({ ...asked(), q: next.trim() || undefined })}
            placeholder="Search lists, events, units…"
            maxQueryLength={ROSTER_SEARCH_MAX_LENGTH}
            dimensions={choices}
            value={facets}
            onChange={chooseFacet}
            period={{
              label: 'Played',
              value: periodSearch(search),
              onChange: (next) => void choose({ ...asked(), period: undefined, from: undefined, to: undefined, ...next }),
            }}
            onClear={() => void choose({})}
            updating={updating}
            summary={active && lists ? countLabel(total, 'list') : null}
          />
          <MostTaken
            dimensions={first?.lines ? countedUnder(first.lines) : choices}
            // Each press adds to what is chosen now, while the lines stay those of the faction they were counted for.
            value={{ ...facets, faction: counted.faction }}
            latest={() => facetsOf(asked(), WINNING_FACETS)}
            onChange={chooseFacet}
          />
        </div>
        {open.isError ? <Problem>Could not open that list: {errorMessage(open.error)}</Problem> : null}
        {create.saveError ? <Problem>{create.saveError}</Problem> : null}
        <section ref={results} data-onboarding="discover-results">
          <SectionHeading title="Tournament lists" count={lists ? total : undefined} className="mb-1" />
          <p className="text-xs text-dim">
            Browse published top-ten lists from Warhammer 40,000 tournaments with at least 16 players and top-four lists from smaller
            events. Sources include <TournamentListSources />. Lists that are no longer legal are marked.
          </p>
          <div className={cn('mt-3 space-y-3', updatingClass(updating))}>
            {result.isError && !result.isFetchNextPageError ? (
              <PageState
                headingLevel={2}
                title="Could not load tournament lists"
                explanation="The tournament lists could not be loaded. Try again."
                action={
                  <Button variant="outline" onClick={() => void result.refetch()} disabled={result.isFetching}>
                    Try again
                  </Button>
                }
              />
            ) : result.isPending || lists === null || (checking && !lists.length && !active) ? (
              <PageState
                headingLevel={2}
                title="Checking tournament lists"
                explanation="Tournament lists are being checked against today’s data. They appear here as they are checked."
                icon={Trophy}
              />
            ) : shown.length ? (
              <>
                {checking ? (
                  <p className="text-xs text-dim">
                    Showing the lists checked so far. More appear as the rest are checked against today’s data.
                  </p>
                ) : null}
                <WinningListRows
                  shown={shown}
                  // By its own book, else its family's where the index leaves that rules version out.
                  factionOf={(list) => factionById.get(list.catalogueId) ?? factionById.get(listFamilyId(list))}
                  dispositionName={(id) => references?.dispositions.find((entry) => entry.id === id)?.name}
                  openingId={open.isPending ? open.variables?.id : undefined}
                  disabled={open.isPending}
                  onImport={(list) => (another ? another() : open.mutate(list))}
                  restoreIndex={scroll.restoreIndex}
                  onRestored={scroll.finishRestore}
                />
                {result.isFetchNextPageError ? (
                  <Button variant="outline" onClick={loadMore}>
                    Retry loading more lists
                  </Button>
                ) : pages.at(-1)?.next ? (
                  // They stay while a filter's lists are on their way: drawn again with each answer, they would hold it up.
                  <MoreLists loading={result.isFetching || updating} onLoad={loadMore} first={false} />
                ) : null}
              </>
            ) : active ? (
              <NoFilterMatches>No tournament lists match these filters</NoFilterMatches>
            ) : (
              <PageState
                headingLevel={2}
                title="No tournament lists yet."
                explanation="Tournament lists appear here once they import cleanly."
                icon={Trophy}
              />
            )}
          </div>
        </section>
      </PageContent>
      {account.prompt}
    </main>
  )
}

/** Scrolled down, the page holds many hundred heavy cards, so only those near the viewport are drawn. */
function WinningListRows({
  shown,
  factionOf,
  dispositionName,
  openingId,
  disabled,
  onImport,
  restoreIndex,
  onRestored,
}: {
  shown: readonly WinningList[]
  factionOf: (list: WinningList) => RosterSummaryFaction | undefined
  dispositionName: (id: string) => string | undefined
  openingId?: string
  disabled: boolean
  onImport: (list: WinningList) => void
  restoreIndex?: number
  onRestored?: () => void
}) {
  return (
    <VirtualRosterRows rows={shown} rowKey={(list) => list.id} restoreIndex={restoreIndex} onRestored={onRestored}>
      {(list) => (
        <WinningListCard
          list={list}
          faction={factionOf(list)}
          dispositionName={list.disposition ? dispositionName(list.disposition) : undefined}
          opening={openingId === list.id}
          disabled={disabled}
          onImport={() => onImport(list)}
        />
      )}
    </VirtualRosterRows>
  )
}

export function WinningListCard({
  list,
  faction,
  dispositionName,
  opening,
  disabled,
  onImport,
  discoverySearch,
  fromSaved,
  onOpen,
  activity,
}: {
  list: WinningList
  faction?: RosterSummaryFaction
  dispositionName?: string
  opening: boolean
  disabled: boolean
  onImport: () => void
  discoverySearch?: DiscoverSearch
  /** Opened from Saved, so the list's page leads back there. */
  fromSaved?: boolean
  onOpen?: () => void
  /** Null leaves the counts out, for a row shown outside Discover's feed. */
  activity?: RosterActivity | null
}) {
  const roster = { ...list, pointsBudget: null, waivedRules: [], updatedAt: Date.parse(list.event.date) }
  const title = rosterTitle(roster, faction)
  return (
    <article data-winning-list={title} className={ROSTER_ROW} style={rosterCardStyle(faction)}>
      {/* Opening a list imports it on the server, so passing a pointer or a finger over cards must not ask for each. */}
      <Link
        to="/rosters/winning/$listId"
        params={{ listId: list.id }}
        preload={false}
        onClick={onOpen}
        state={(state) => ({ ...state, fromWinningLists: true, discoverySearch, fromSaved })}
        className={ROSTER_ROW_LINK}
      >
        <RosterSummary
          roster={roster}
          faction={faction}
          dispositionName={dispositionName}
          points={list.points}
          problem={list.problem}
          showLock={false}
          showLegality
          dateLabel={discoverySearch ? 'event' : 'played'}
        />
      </Link>
      <div className={ROSTER_ROW_FOOT}>
        {discoverySearch ? <span className="chip shrink-0">Tournament list</span> : null}
        <span className="chip shrink-0">{placingLabel(list.placing)}</span>
        <span className="shrink-0">{list.record}</span>
        {list.event.url ? (
          <a href={list.event.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1 underline">
            <span className="truncate">{list.event.name}</span>
            <ExternalLink className="size-3 shrink-0" aria-hidden />
          </a>
        ) : (
          <span className="min-w-0 truncate">{list.event.name}</span>
        )}
        {list.event.players ? <span className="shrink-0">{countLabel(list.event.players, 'player')}</span> : null}
        {list.reportedPoints !== null && list.reportedPoints !== list.points ? (
          <span className="shrink-0">was {list.reportedPoints} points</span>
        ) : null}
        <span className={ROSTER_ROW_ACTIONS}>
          <SaveListToggle list={{ source: 'tournament', id: list.id }} name={title} />
          <Button variant="ghost" size="sm" disabled={disabled} onClick={onImport} aria-label={`Duplicate ${title}`}>
            <Copy /> {opening ? 'Opening…' : 'Duplicate'}
          </Button>
          {discoverySearch && activity !== null ? <RosterActivityCounts activity={activity} /> : null}
        </span>
      </div>
    </article>
  )
}
