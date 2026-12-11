import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { GAME_SIZES, battleSizeOptionLabel } from '../../../core/battle'
import { countBy } from '../../../core/collections'
import { type FacetAddress, facetMatches, facetText } from '../../../core/listFilter'
import { matchesRosterAssessment, rosterAssessmentFilterActive, ROSTER_SEARCH_MAX_LENGTH } from '../../../core/rosterDiscovery'
import { compareRosters, type RosterSort } from '../../../core/rosterSort'
import { useFavouriteFactions } from '../../favouriteFactions'
import { useListFactions } from '../../listFactions'
import { countedDimension, FilterBar, type FilterDimension } from '../../components/FilterBar'
import { ungrouped } from '../../components/SearchableSelect'
import { factionIndexQuery } from '../../queries'
import { facetsOf } from '../../searchParams'
import { countLabel, matchesSearch } from '../../text'
import type { LentRoster } from './LentRosters'
import {
  NO_MATCHES_BESIDE_FILTERS,
  RosterSortMenu,
  ROSTER_ASSESSMENT_DIMENSIONS,
  rosterDetachmentDimension,
  rosterFactionDimension,
} from './RosterFilters'
import type { SavedRoster } from './rosterLibrary'
import { useRosterPages } from './rosterPages'
import { rosterTitle } from './RosterSummary'
import { SAVED_ROSTER_FACETS, savedRosterCounts, type SavedRosterCountRow } from './savedRosterCounts'

const FACETS = SAVED_ROSTER_FACETS
type ChoiceSearch = { q?: string; sort?: RosterSort } & Partial<Record<(typeof FACETS)[number], FacetAddress>>

/**
 * The library's search, filters and sort over the lists a dialog offers, your own and those lent to you.
 *
 * Held in the dialog's owner rather than the address, so a filter outlives closing the dialog but not the page.
 */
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
  const searched = (roster: SavedRoster) => {
    const faction = factionOf(roster)
    return !search.q || matchesSearch(`${rosterTitle(roster, faction)} ${faction?.displayName ?? ''}`, search.q)
  }
  const matches = (roster: SavedRoster) => {
    const faction = factionOf(roster)
    return (
      facetMatches(facets.faction, faction ? [faction.slug] : []) &&
      facetMatches(facets.detachment, roster.detachmentIds) &&
      facetMatches(facets.size, [String(roster.limit)]) &&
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

  const perSize = countBy(all, (roster) => roster.limit)
  // Each choice says how many lists it would leave beside the search and the other filters. Your own lists are priced
  // only while legality or points is chosen, and then only those the other filters keep: until a list a count could
  // include is priced, that count shows no number rather than a nought that may be wrong.
  const countRow = (roster: SavedRoster, assessment: SavedRosterCountRow['assessment']): SavedRosterCountRow => ({
    faction: index ? (factionOf(roster)?.slug ?? null) : undefined,
    detachmentIds: roster.detachmentIds,
    limit: roster.limit,
    assessment,
  })
  const counts = savedRosterCounts(
    [
      ...rosters.filter(searched).map((roster) => countRow(roster, assessed.byId.get(roster.id))),
      ...lent.filter(({ summary }) => searched(summary)).map(({ summary, points, problem }) => countRow(summary, { points, problem })),
    ],
    facets,
  )
  // Each list under the faction it is filed under now, so one saved on an older book still finds its faction.
  const filed = all.map((roster) => ({
    catalogueId: factionOf(roster)?.id ?? roster.catalogueId,
    detachmentIds: roster.detachmentIds,
  }))
  const dimensions: FilterDimension[] = [
    rosterFactionDimension(filed, factions, favourites),
    rosterDetachmentDimension(filed, factions),
    {
      key: 'size',
      label: 'Battle size',
      // A battle that fixes the size leaves one choice, which would only take room.
      pinned: perSize.size > 1,
      groups: ungrouped(
        GAME_SIZES.filter((size) => perSize.has(size.limit)).map((size) => ({
          label: battleSizeOptionLabel(size),
          value: String(size.limit),
        })),
      ),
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
    /** Whether a list a legality or points filter judges could not be priced, and so is missing. */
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
