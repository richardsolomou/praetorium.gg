import { Link } from '@tanstack/react-router'
import { GAME_SIZES, battleSizeOptionLabel } from '../../../core/battle'
import { countBy } from '../../../core/collections'
import { facetMatches, facetText } from '../../../core/listFilter'
import { matchesRosterAssessment, ROSTER_SEARCH_MAX_LENGTH } from '../../../core/rosterDiscovery'
import { sortRosters } from '../../../core/rosterSort'
import { countedDimension, FilterBar, type FilterDimension } from '../../components/FilterBar'
import { NoFilterMatches } from '../../components/NoFilterMatches'
import { ungrouped } from '../../components/SearchableSelect'
import { useListFactions } from '../../listFactions'
import type { QueryData, factionIndexQuery } from '../../queries'
import { facetsOf } from '../../searchParams'
import { PLAYER_ROSTER_FACETS, type PlayerRosterSearch } from './profileSearch'
import { countLabel, matchesSearch } from '../../text'
import {
  NO_MATCHES_BESIDE_FILTERS,
  RosterSortMenu,
  ROSTER_POINTS_DIMENSION,
  rosterDetachmentDimension,
  rosterFactionDimension,
} from '../rosters/RosterFilters'
import { ROSTER_ROW, rosterCardStyle, ROSTER_ROW_LINK, ROSTER_ROWS, RosterSummary, rosterTitle } from '../rosters/RosterSummary'
import type { SavedRoster } from '../rosters/rosterLibrary'
import { savedRosterCounts } from '../rosters/savedRosterCounts'

type IndexedFaction = NonNullable<QueryData<typeof factionIndexQuery>>['factions'][number]

/**
 * The lists this player has published, narrowed in the browser since all of them are already here.
 *
 * The same summary the owner's own library draws, in a row without the controls
 * that belong to an owner: a reader of somebody else's profile can open a list and
 * nothing else. Private and unlisted lists are not here — an unlisted one is a link
 * its owner handed somebody, and a list of those would be handing it to everybody.
 */
export function PlayerRosters({
  rosters,
  totals,
  factions,
  factionsLoading,
  favourites,
  search,
  onChange,
}: {
  rosters: readonly SavedRoster[]
  totals: ReadonlyMap<string, { points: number | null; label: string }>
  factions: readonly IndexedFaction[]
  factionsLoading: boolean
  favourites: ReadonlySet<string>
  search: PlayerRosterSearch
  onChange: (next: PlayerRosterSearch) => void
}) {
  const facets = facetsOf(search, PLAYER_ROSTER_FACETS)
  const listFactions = useListFactions(
    { factions },
    rosters.map((roster) => roster.catalogueId),
  )
  const factionOf = (roster: SavedRoster) => listFactions.factionOf(roster.catalogueId)
  const searched = rosters.filter((roster) => {
    const faction = factionOf(roster)
    return !search.q || matchesSearch(`${rosterTitle(roster, faction)} ${faction?.displayName ?? ''}`, search.q)
  })
  const shown = sortRosters(
    searched.filter((roster) => {
      const faction = factionOf(roster)
      return (
        facetMatches(facets.faction, faction ? [faction.slug] : []) &&
        facetMatches(facets.detachment, roster.detachmentIds) &&
        facetMatches(facets.size, [String(roster.limit)]) &&
        // A list the totals have not priced passes only an exclusion, as everywhere else rosters are narrowed by points.
        (!facets.points ||
          matchesRosterAssessment({ points: facets.points }, { points: totals.get(roster.id)?.points ?? null, problem: null }))
      )
    }),
    search.sort ?? 'updated-desc',
  )
  // The choices are what this player has published, each saying how many lists it would leave beside the search and
  // the other filters. The totals arrive with the lists, so a list they leave unpriced counts under no points band.
  const perSize = countBy(rosters, (roster) => roster.limit)
  const counts = savedRosterCounts(
    searched.map((roster) => ({
      faction: factionsLoading ? undefined : (factionOf(roster)?.slug ?? null),
      detachmentIds: roster.detachmentIds,
      limit: roster.limit,
      assessment: { points: totals.get(roster.id)?.points ?? null },
    })),
    facets,
  )
  // Each list under the faction it is filed under now, so one saved on an older book still finds its faction.
  const filed = rosters.map((roster) => ({
    catalogueId: factionOf(roster)?.id ?? roster.catalogueId,
    detachmentIds: roster.detachmentIds,
  }))
  const dimensions: FilterDimension[] = [
    rosterFactionDimension(filed, factions, favourites),
    rosterDetachmentDimension(filed, factions),
    {
      key: 'size',
      label: 'Battle size',
      pinned: true,
      groups: ungrouped(
        GAME_SIZES.filter((size) => perSize.has(size.limit)).map((size) => ({
          label: battleSizeOptionLabel(size),
          value: String(size.limit),
        })),
      ),
    },
    ROSTER_POINTS_DIMENSION,
  ].map((dimension) =>
    countedDimension(dimension, counts[dimension.key as (typeof PLAYER_ROSTER_FACETS)[number]], NO_MATCHES_BESIDE_FILTERS),
  )
  const { sort } = search
  return (
    <section data-player-rosters className="space-y-4">
      {rosters.length > 1 ? (
        <FilterBar
          scope="rosters:player"
          label="Roster"
          query={search.q ?? ''}
          onQuery={(next) => onChange({ ...search, q: next.trim() || undefined })}
          placeholder="Search rosters…"
          maxQueryLength={ROSTER_SEARCH_MAX_LENGTH}
          dimensions={dimensions}
          value={facets}
          onChange={(key, facet) => onChange({ ...search, [key]: facetText(facet) })}
          onClear={() => onChange({ sort })}
          sort={<RosterSortMenu value={sort ?? 'updated-desc'} onChange={(next) => onChange({ ...search, sort: next })} />}
          summary={countLabel(shown.length, 'roster')}
        />
      ) : null}
      {shown.length ? (
        // On a phone the stack runs to the screen's edges, each card's text on the gutter. With no filter bar above it, the
        // tab rail's rule tops the stack there, so the first card drops its own rather than doubling it.
        <div className={`phone-bleed ${ROSTER_ROWS} ${rosters.length > 1 ? '' : 'max-sm:[&>:first-child]:border-t-0'}`}>
          {shown.map((roster) => (
            <article key={roster.id} data-roster={roster.name} className={ROSTER_ROW} style={rosterCardStyle(factionOf(roster))}>
              <Link to="/rosters/$id" params={{ id: roster.id }} className={ROSTER_ROW_LINK}>
                <RosterSummary
                  // Every list here is public, so saying so on each row tells the reader nothing.
                  roster={{ ...roster, visibility: undefined }}
                  faction={factionOf(roster)}
                  points={totals.get(roster.id)?.points}
                  label={totals.get(roster.id)?.label}
                  factionLoading={factionsLoading || listFactions.pending(roster.catalogueId)}
                  showLock={false}
                />
              </Link>
            </article>
          ))}
        </div>
      ) : (
        <NoFilterMatches>No rosters match these filters.</NoFilterMatches>
      )}
    </section>
  )
}
