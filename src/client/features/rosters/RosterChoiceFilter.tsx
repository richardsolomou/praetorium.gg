import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { listSizeChoices } from '../../../core/battleFormat'
import { listSizeKey } from '../../../core/combatPatrol'
import { countBy } from '../../../core/collections'
import { type FacetAddress, facetMatches, facetText } from '../../../core/listFilter'
import { matchesRosterAssessment, rosterAssessmentFilterActive, ROSTER_SEARCH_MAX_LENGTH } from '../../../core/rosterDiscovery'
import { compareRosters, type RosterSort } from '../../../core/rosterSort'
import { routeSlug } from '../../../core/slug'
import { useFavouriteFactions } from '../../favouriteFactions'
import { useListFactions } from '../../listFactions'
import { countedDimension, FilterBar, type FilterDimension } from '../../components/FilterBar'
import { ungrouped } from '../../components/SearchableSelect'
import { factionIndexQuery } from '../../queries'
import { facetsOf } from '../../searchParams'
import { countLabel, matchesSearch } from '../../text'
import type { LentRoster } from './LentRosters'
import { NO_MATCHES_BESIDE_FILTERS, RosterSortMenu, ROSTER_ASSESSMENT_DIMENSIONS, rosterArmyDimensions } from './RosterFilters'
import type { SavedRoster } from './rosterLibrary'
import { useRosterPages } from './rosterPages'
import { rosterTitle } from './RosterSummary'
import { SAVED_ROSTER_FACETS, savedRosterCounts, type SavedRosterCountRow } from './savedRosterCounts'

const FACETS = SAVED_ROSTER_FACETS
type ChoiceSearch = { q?: string; sort?: RosterSort } & Partial<Record<(typeof FACETS)[number], FacetAddress>>

export function useRosterChoiceFilter({ rosters, lent }: { rosters: readonly SavedRoster[]; lent: readonly LentRoster[] }) {
  const [search, setSearch] = useState<ChoiceSearch>({})
  const { data: index } = useQuery(factionIndexQuery())
  const { favourites } = useFavouriteFactions()
  const factions = index?.factions ?? []
  const all = [...rosters, ...lent.map(({ summary }) => summary)]
  const listFactions = useListFactions(
    index,
    all.map((roster) => roster.catalogueId),
  )
  const facets = facetsOf(search, FACETS)
  const needsAssessment = rosterAssessmentFilterActive(facets)
  const factionOf = (roster: SavedRoster) => listFactions.factionOf(roster.catalogueId)
  const armyOf = (roster: SavedRoster) => {
    const faction = factionOf(roster)
    return faction ? routeSlug(faction.displayName) : null
  }
  const searched = (roster: SavedRoster) => {
    const faction = factionOf(roster)
    return !search.q || matchesSearch(`${rosterTitle(roster, faction)} ${faction?.displayName ?? ''}`, search.q)
  }
  const matches = (roster: SavedRoster) => {
    const army = armyOf(roster)
    return (
      facetMatches(facets.faction, army ? [army] : []) &&
      facetMatches(facets.detachment, roster.detachmentIds) &&
      facetMatches(facets.size, [listSizeKey(roster)]) &&
      searched(roster)
    )
  }
  const candidates = rosters.filter(matches)
  // Only lists this filter has to judge are priced beyond the ones on screen; a lent list arrives priced.
  const assessed = useRosterPages(needsAssessment ? candidates.map((roster) => roster.id) : [], true)
  const assess = (entry: { points?: number | null; problem?: string | null } | undefined) =>
    !needsAssessment || Boolean(entry && matchesRosterAssessment(facets, { points: entry.points ?? null, problem: entry.problem ?? null }))
  const shownRosters = candidates.filter((roster) => assess(assessed.byId.get(roster.id)))
  const sort = search.sort ?? 'updated-desc'
  const shownLent = lent
    .filter(({ summary, points, problem }) => matches(summary) && assess({ points, problem }))
    .toSorted((left, right) => compareRosters(sort)(left.summary, right.summary))

  const perSize = countBy(all, listSizeKey)
  // Lists are priced only while legality or points is chosen, and a count that could include an unpriced one shows no
  // number rather than a nought.
  const countRow = (roster: SavedRoster, assessment: SavedRosterCountRow['assessment']): SavedRosterCountRow => ({
    faction: index ? armyOf(roster) : undefined,
    detachmentIds: roster.detachmentIds,
    size: listSizeKey(roster),
    assessment,
  })
  const counts = savedRosterCounts(
    [
      ...rosters.filter(searched).map((roster) => countRow(roster, assessed.byId.get(roster.id))),
      ...lent.filter(({ summary }) => searched(summary)).map(({ summary, points, problem }) => countRow(summary, { points, problem })),
    ],
    facets,
  )
  const dimensions: FilterDimension[] = [
    ...rosterArmyDimensions(all, factionOf, factions, favourites),
    {
      key: 'size',
      label: 'Battle size',
      // A battle that fixes the size leaves one choice, which would only take room.
      pinned: perSize.size > 1,
      groups: ungrouped(listSizeChoices(all)),
    },
    ...ROSTER_ASSESSMENT_DIMENSIONS,
  ].map((dimension) => countedDimension(dimension, counts[dimension.key as (typeof FACETS)[number]], NO_MATCHES_BESIDE_FILTERS))
  const { sort: _sort, ...address } = search
  const count = shownRosters.length + shownLent.length
  return {
    rosters: shownRosters,
    lent: shownLent,
    sort,
    /** Whether the lists a legality or points filter judges are still being priced. */
    pending: needsAssessment && assessed.results.some((result) => result.isPending),
    failed: needsAssessment && assessed.results.some((result) => result.isError),
    // A filter left on by an earlier opening stays visible, or nothing would say what hides the lists.
    bar:
      all.length > 1 || Object.values(address).some(Boolean) ? (
        <FilterBar
          scope="rosters:choose"
          label="Roster"
          query={search.q ?? ''}
          onQuery={(next) => setSearch({ ...search, q: next.trim() || undefined })}
          placeholder="Search rosters…"
          maxQueryLength={ROSTER_SEARCH_MAX_LENGTH}
          dimensions={dimensions}
          value={facets}
          onChange={(key, facet) => setSearch({ ...search, [key]: facetText(facet) })}
          onClear={() => setSearch({ sort: search.sort })}
          sort={<RosterSortMenu value={sort} onChange={(next) => setSearch({ ...search, sort: next })} />}
          summary={countLabel(count, 'roster')}
        />
      ) : null,
  }
}
