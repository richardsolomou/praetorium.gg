import { GuideHelp } from '../onboarding/GuideHelp'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { Copy, ExternalLink, Trophy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { type Facet, facetActive, facetMatches, facetText, periodBounds, withinPeriod } from '../../../core/listFilter'
import { editionFamilyId, listFamilyId } from '../../../core/catalogueEdition'
import { groupBy } from '../../../core/collections'
import { routeSlug } from '../../../core/slug'
import { unitEntryIds } from '../../../core/listedUnits'
import { ROSTER_SEARCH_MAX_LENGTH } from '../../../core/rosterDiscovery'
import { PageContent, PageHeader } from '../../components/Page'
import { PageState } from '../../components/PageState'
import { Problem } from '../../components/Problem'
import { ungrouped } from '../../components/SearchableSelect'
import { countedDimension, FilterBar, type FilterDimension } from '../../components/FilterBar'
import { NoFilterMatches } from '../../components/NoFilterMatches'
import { useFavouriteFactions } from '../../favouriteFactions'
import { winningList } from '../../functions'
import { factionIndexQuery, gameReferencesQuery, meQuery, type QueryData, winningListsQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { facetsOf, periodSearch } from '../../searchParams'
import { countLabel, placingLabel } from '../../text'
import { useClientValue } from '../../useClientValue'
import { EVENT_SIZE_BANDS, MAX_TOURNAMENT_PLACING, tournamentEventSize } from '../../../core/tournamentDiscovery'
import { VirtualRosterRows } from './VirtualRosterRows'
import { RosterActivityCounts } from './RosterActivityCounts'
import type { RosterActivity } from '../../../core/rosterTrending'
import { useAccountPrompt } from './AccountPrompt'
import { factionSelectGroups } from './builder/factions'
import { CreateRoster } from './CreateRoster'
import { factionFamilies } from './factionFamilies'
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
import { WINNING_FACETS, type DiscoverSearch, type WinningSearch } from './rosterSearch'
import {
  listsOffering,
  winningListCounts,
  winningListFilters,
  winningListMatches,
  winningListTotals,
  type WinningListFacts,
} from './winningListCounts'
import { NO_MATCHES_BESIDE_FILTERS } from './RosterFilters'
import { SaveListToggle } from './SaveListToggle'
import { MostTaken, narrowing } from './MostTaken'
import { sharesByFaction, showsShares, tournamentShares } from './tournamentShares'

export type WinningList = NonNullable<QueryData<typeof winningListsQuery>['lists']>[number]

export const PLACING_GROUPS = ungrouped(
  Array.from({ length: MAX_TOURNAMENT_PLACING }, (_, index) => ({ label: placingLabel(index + 1), value: String(index + 1) })),
)
export const PLAYERS_GROUPS = ungrouped(EVENT_SIZE_BANDS.map(({ value, label }) => ({ value, label })))
const LEGALITY_GROUPS = ungrouped([
  { label: 'Legal today', value: 'legal' },
  { label: 'No longer legal', value: 'outdated' },
])
const legality = (list: WinningList) => (list.problem ? 'outdated' : 'legal')

/** Tournament lists that import into a roster with nothing to fix, legal today or not, each opening the import review. */
export function WinningListsPage({ search }: { search: WinningSearch }) {
  const navigate = useNavigate()
  const { data: me } = useQuery(meQuery())
  const factionIndex = useQuery(factionIndexQuery())
  const factions = factionIndex.data?.factions ?? []
  const { data: references } = useQuery(gameReferencesQuery())
  const { favourites } = useFavouriteFactions(Boolean(me))
  const result = useQuery(winningListsQuery())
  // Read once, so a period filter does not shift between renders.
  const [now] = useState(() => Date.now())
  const facets = facetsOf(search, WINNING_FACETS)
  const lists = result.data?.lists ?? null
  const checking = result.data?.checking ?? true

  const families = factionFamilies(factions)
  const factionGroups = factionSelectGroups(
    families.map((faction) => ({ ...faction, id: faction.slug })),
    new Set(families.filter((faction) => favourites.has(faction.id)).map((faction) => faction.slug)),
  )
  // Faction choices are slugs of any rules version; a list carries every slug of its faction family.
  const slugsOfFamily = groupBy(factions, (faction) => editionFamilyId(faction.id))
  const filters = winningListFilters(facets, new Set(factions.map((faction) => faction.slug)))
  const read = (lists ?? []).map((list) => {
    // By its own book, else its family's where the index leaves that rules version out.
    const faction = factions.find((entry) => entry.id === list.catalogueId) ?? factions.find((entry) => entry.id === listFamilyId(list))
    const detachments = list.detachmentIds.flatMap((id) => {
      const found = faction?.detachments.find((entry) => entry.id === id)
      return found ? [{ name: found.name, slug: routeSlug(found.name), page: found.referenceRoute }] : []
    })
    const facts: WinningListFacts = {
      faction: (slugsOfFamily.get(listFamilyId(list)) ?? []).map((entry) => entry.slug),
      detachment: detachments.map((detachment) => detachment.slug),
      // By each of a unit's entry IDs, so a link naming the one no row shows still finds its lists.
      unit: list.datasheets.flatMap((datasheet) => unitEntryIds(datasheet.id, faction?.listedAs)),
      disposition: list.disposition ? [list.disposition] : [],
      placing: [String(list.placing)],
      players: [tournamentEventSize(list.event.players)],
      legality: [legality(list)],
    }
    return { list, faction, detachments, facts }
  })
  const bounds = periodBounds(search, now)
  const query = search.q?.trim().toLocaleLowerCase()
  // The period and search narrow what every count counts; the filters each count beside the others.
  const searched = read.filter(
    ({ list, faction, detachments }) =>
      withinPeriod(Date.parse(list.event.date), bounds) &&
      (!query ||
        [
          list.name,
          list.event.name,
          faction?.displayName ?? '',
          ...detachments.map((detachment) => detachment.name),
          ...list.datasheets.map((datasheet) => datasheet.name),
        ]
          .join('\n')
          .toLocaleLowerCase()
          .includes(query)),
  )
  const shown = searched.filter(({ facts }) => winningListMatches(facts, filters))
  // Which factions offer each Detachment, so one shared by several chapters is read among all of theirs.
  const offeredBy = new Map<string, Set<string>>()
  for (const { slug, detachments } of families)
    for (const { name } of detachments) offeredBy.set(routeSlug(name), (offeredBy.get(routeSlug(name)) ?? new Set()).add(slug))
  /** The faction a Detachment or unit belongs to or, where several do, the book they share a heading with. */
  const emblemOf = (every: ReadonlySet<string> | undefined) => {
    // Within one faction every choice would wear the same emblem, which tells none apart.
    if (facets.faction?.in.length === 1) return undefined
    // Among the factions chosen it wears theirs, where one alone offers it.
    const own = [...(every ?? [])].filter((slug) => facets.faction?.in.includes(slug))
    const offering = own.length ? new Set(own) : every
    const shelves = factionGroups.filter(({ items }) => items.some(({ value }) => offering?.has(value)))
    if (offering?.size === 1) return shelves[0]?.items.find(({ value }) => offering.has(value))?.faction
    return shelves.length === 1 ? shelves[0]!.items.find(({ label }) => label === shelves[0]!.label)?.faction : undefined
  }
  // A detachment's choices follow the factions chosen, and one several chapters share is one choice.
  const detachmentChoices = [
    ...new Map(
      read
        .filter(({ facts }) => facetMatches(filters.faction, facts.faction))
        .flatMap(({ detachments }) => detachments.map((detachment) => [detachment.slug, detachment.name] as const)),
    ),
  ]
    .map(([value, label]) => ({ value, label, faction: emblemOf(offeredBy.get(value)) }))
    .toSorted((left, right) => left.label.localeCompare(right.label))
  // Whose lists take each unit, so one a single faction fields wears its emblem and an ally of several armies wears none.
  const fieldedBy = new Map<string, Set<string>>()
  for (const { list, faction } of read) {
    const slug = families.find(({ family }) => family === listFamilyId(list))?.slug
    if (!slug || !faction) continue
    for (const { id } of list.datasheets) fieldedBy.set(id, (fieldedBy.get(id) ?? new Set()).add(slug))
  }
  // Units follow the factions chosen too, so the choices are what those lists field, once each, and an ID a link chose.
  const chosenUnits = new Set([...(facets.unit?.in ?? []), ...(facets.unit?.out ?? [])])
  const unitChoices = [
    ...new Map(
      read
        .filter(({ facts }) => facetMatches(filters.faction, facts.faction))
        .flatMap(({ list, faction }) =>
          list.datasheets.flatMap(({ id, name }) =>
            unitEntryIds(id, faction?.listedAs)
              .filter((entryId) => entryId === id || chosenUnits.has(entryId))
              .map((entryId) => [entryId, name] as const),
          ),
        ),
    ),
  ]
    .map(([value, label]) => ({ value, label, faction: emblemOf(fieldedBy.get(value)) }))
    .toSorted((left, right) => left.label.localeCompare(right.label))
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
  // Counted once every list is checked and the factions are in, so a list still arriving never makes a choice nought.
  const countable = lists && !checking && factionIndex.isSuccess ? searched.map(({ facts }) => facts) : undefined
  const countedUnder = (asked: typeof filters) => {
    const counts = countable && winningListCounts(countable, asked)
    const totals = countable && winningListTotals(countable, asked)
    return dimensions.map((dimension) => {
      const key = dimension.key as (typeof WINNING_FACETS)[number]
      return countedDimension(
        dimension,
        counts?.[key],
        NO_MATCHES_BESIDE_FILTERS,
        showsShares(key, facets.faction)
          ? tournamentShares(totals?.[key])
          : // Choosing one Detachment changes what the others are counted among, so then only the numbers are said.
            key === 'detachment' && countable && !facetActive(filters.detachment)
            ? sharesByFaction(listsOffering(countable, filters, offeredBy))
            : undefined,
      )
    })
  }
  const counted = countedUnder(filters)
  const lineFilters = narrowing(filters)
  const active = Object.values(search).some(Boolean)
  const choose = (next: WinningSearch) =>
    void navigate({ to: '/rosters', search: { view: 'tournament-lists', ...next }, replace: true, resetScroll: false })
  const chooseFacet = (key: string, facet: Facet | undefined) => choose({ ...search, [key]: facetText(facet) })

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
            onQuery={(next) => choose({ ...search, q: next.trim() || undefined })}
            placeholder="Search lists, events, units…"
            maxQueryLength={ROSTER_SEARCH_MAX_LENGTH}
            dimensions={counted}
            value={facets}
            onChange={chooseFacet}
            period={{
              label: 'Played',
              value: periodSearch(search),
              onChange: (next) => choose({ ...search, period: undefined, from: undefined, to: undefined, ...next }),
            }}
            onClear={() => choose({})}
            summary={active && lists ? countLabel(shown.length, 'list') : null}
          />
          <MostTaken dimensions={lineFilters === filters ? counted : countedUnder(lineFilters)} value={facets} onChange={chooseFacet} />
        </div>
        {open.isError ? <Problem>Could not open that list: {errorMessage(open.error)}</Problem> : null}
        {create.saveError ? <Problem>{create.saveError}</Problem> : null}
        <section data-onboarding="discover-results">
          <SectionHeading title="Tournament lists" count={lists ? shown.length : undefined} className="mb-1" />
          <p className="text-xs text-dim">
            Browse published top-ten lists from Warhammer 40,000 tournaments with at least 16 players and top-four lists from smaller
            events. Sources include <TournamentListSources />. Lists that are no longer legal are marked.
          </p>
          <div className="mt-3 space-y-3">
            {result.isError ? (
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
            ) : result.isPending || lists === null || (checking && !lists.length) ? (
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
                  dispositionName={(id) => references?.dispositions.find((entry) => entry.id === id)?.name}
                  openingId={open.isPending ? open.variables?.id : undefined}
                  disabled={open.isPending}
                  onImport={(list) => (another ? another() : open.mutate(list))}
                />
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

/** Each check adds lists to a page of many hundred heavy cards, so only those near the viewport are drawn. */
function WinningListRows({
  shown,
  dispositionName,
  openingId,
  disabled,
  onImport,
}: {
  shown: { list: WinningList; faction?: RosterSummaryFaction }[]
  dispositionName: (id: string) => string | undefined
  openingId?: string
  disabled: boolean
  onImport: (list: WinningList) => void
}) {
  return (
    <VirtualRosterRows rows={shown} rowKey={({ list }) => list.id}>
      {({ list, faction }) => (
        <WinningListCard
          list={list}
          faction={faction}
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
