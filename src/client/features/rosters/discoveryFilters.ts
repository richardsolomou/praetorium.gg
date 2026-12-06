import type { PlayedArmyFilter, RosterDiscoveryFilter } from '../../../core/rosterDiscovery'
import type { TrendingFilters } from '../../../core/rosterTrending'
import type { DiscoverCountsFilter } from '../../../core/discoverCounts'
import type { TournamentDiscoveryFilter } from '../../../core/tournamentDiscovery'
import { facetActive, facetMatches } from '../../../core/listFilter'
import { editionFamilyId } from '../../../core/catalogueEdition'
import { rulesVersionStatus } from '../../../core/rosterDiscoveryScope'
import type { factionIndexQuery, QueryData } from '../../queries'
import { facetsOf, periodSearch } from '../../searchParams'
import { DISCOVER_FACETS, DISCOVERY_FACETS, type DiscoverSearch, type RosterDiscoverySearch } from './rosterSearch'

// Apart from the address parsing, because reading retired rules versions needs their whole table.

type IndexedFactions = NonNullable<QueryData<typeof factionIndexQuery>>['factions']

export const DISCOVER_SOURCES = [
  { value: 'community', label: 'Community' },
  { value: 'played', label: 'Battle' },
  { value: 'tournament', label: 'Tournament lists' },
] as const

export function discoverSources(search: DiscoverSearch) {
  const { source, placing, players, result, against } = facetsOf(search, DISCOVER_FACETS)
  const tournamentOnly = placing?.in.length || players?.in.length
  const playedOnly = result?.in.length || against?.in.length
  return {
    community: facetMatches(source, ['community']) && !tournamentOnly && !playedOnly,
    played: facetMatches(source, ['played']) && !tournamentOnly,
    tournament: facetMatches(source, ['tournament']) && !playedOnly,
  }
}

export function tournamentFilter(search: DiscoverSearch, factions: IndexedFactions): TournamentDiscoveryFilter {
  const { placing, players } = facetsOf(search, DISCOVER_FACETS)
  return { ...discoveryFilter(search, factions), placing, players }
}

export function trendingFilters(search: DiscoverSearch, factions: IndexedFactions): TrendingFilters {
  const sources = discoverSources(search)
  return {
    community: sources.community ? discoveryFilter(search, factions) : undefined,
    played: sources.played ? playedFilter(search, factions) : undefined,
    tournament: sources.tournament ? tournamentFilter(search, factions) : undefined,
  }
}

/** The filter the page's address asks for, read against the faction index. An address can name any rules version of a faction. */
export function discoveryFilter(search: RosterDiscoverySearch, factions: IndexedFactions): RosterDiscoveryFilter {
  const { faction, detachment, rules, size, disposition, legality, points, unit, owner } = facetsOf(search, DISCOVERY_FACETS)
  const familyOf = (slug: string) => {
    const named = factions.find((entry) => entry.slug === slug)
    return named ? [editionFamilyId(named.id)] : []
  }
  const family = faction && { in: faction.in.flatMap(familyOf), out: faction.out.flatMap(familyOf) }
  return {
    ...(facetActive(family) ? { faction: family } : {}),
    ...(facetActive(family) && detachment ? { detachment: detachment } : {}),
    ...(rules ? { rules: rules } : {}),
    ...(size ? { size: size } : {}),
    ...(disposition ? { disposition: disposition } : {}),
    ...(legality ? { legality } : {}),
    ...(points ? { points } : {}),
    ...(unit ? { unit } : {}),
    ...(owner ? { owner: owner } : {}),
    ...(search.q ? { q: search.q } : {}),
  }
}

/** The factions, in each rules version the filter allows, whose units the Unit filter offers. */
export const chosenFactionsOf = (filter: RosterDiscoveryFilter, factions: IndexedFactions) => {
  const families = new Set(filter.faction?.in ?? [])
  return factions.filter(
    (faction) => families.has(editionFamilyId(faction.id)) && facetMatches(filter.rules, [rulesVersionStatus(faction) ?? '']),
  )
}

/** Every filter Discover's address holds, for counting what each choice would leave. */
export function discoverCountsFilter(search: DiscoverSearch, factions: IndexedFactions): DiscoverCountsFilter {
  const { source, placing, players } = facetsOf(search, DISCOVER_FACETS)
  return {
    ...playedFilter(search, factions),
    ...(source ? { source } : {}),
    ...(placing ? { placing } : {}),
    ...(players ? { players } : {}),
  }
}

/** The same address read for the Played tab, which also knows how each battle went and when. */
export function playedFilter(search: RosterDiscoverySearch, factions: IndexedFactions): PlayedArmyFilter {
  const { owner: _owner, ...shared } = discoveryFilter(search, factions)
  const { result, against } = facetsOf(search, DISCOVERY_FACETS)
  return {
    ...shared,
    ...(result ? { result: result } : {}),
    ...(against ? { against: against } : {}),
    ...periodSearch(search),
  }
}

/**
 * Discover's tally as its choices read it: a partial one, which left some lists uncounted, reads as none, so its choices
 * stay selectable with no count rather than showing an undercount that rules valid choices out. The server no longer
 * answers one, but a replica still on the version before can while a deploy rolls out or back.
 */
export const wholeTally = <T extends object>(tally: T | null | undefined): Exclude<T, { partial: true }> | null =>
  tally && !('partial' in tally) ? (tally as Exclude<T, { partial: true }>) : null
