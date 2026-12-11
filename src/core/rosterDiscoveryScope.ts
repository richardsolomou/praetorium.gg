import { editionFamilyId, listFamilyId, rulesVersionDetails, type CatalogueEdition } from './catalogueEdition'
import { facetActive, facetMatches, type Facet } from './listFilter'
import { ROSTER_DISCOVERY_MAX_SCOPE_IDS, type RosterDiscoveryFilter, type RulesVersionStatus } from './rosterDiscovery'
import { matchesSearch } from './text'

type IndexedFaction = {
  id: string
  detachments?: readonly { id: string }[]
  edition?: Pick<CatalogueEdition, 'name' | 'status' | 'description'> | null
  rulesName?: string
  isDefault?: boolean
}

export function rulesVersionStatus(faction: IndexedFaction): RulesVersionStatus | null {
  const { status } = rulesVersionDetails(faction)
  return status === 'Current' ? 'current' : status === 'Archived' ? 'archived' : status === 'Preview' ? 'preview' : null
}

type ArmyFilter = Pick<RosterDiscoveryFilter, 'faction' | 'detachment' | 'rules'>

/**
 * The saved IDs a page can hold for this filter, or null when no rules version in the index matches it. `factions` holds
 * each ID a list can be saved on beside the index entry it reads as, so a bare book ID the index leaves out is asked for
 * under the rules version it is filed under.
 */
export function discoveryScope(filter: ArmyFilter, factions: ReadonlyMap<string, IndexedFaction>) {
  const inScope = ([id, faction]: readonly [string, IndexedFaction]) =>
    facetMatches(filter.faction, [editionFamilyId(id)]) && facetMatches(filter.rules, [rulesVersionStatus(faction) ?? ''])
  const catalogueIds = facetActive(filter.faction) || facetActive(filter.rules) ? [...factions].filter(inScope).map(([id]) => id) : null
  if (catalogueIds && !catalogueIds.length) return null
  return {
    catalogueIds,
    detachmentIds: filter.detachment?.in.length ? [...filter.detachment.in] : null,
    excludedDetachmentIds: filter.detachment?.out.length ? [...filter.detachment.out] : [],
  }
}

/**
 * The saved IDs of every faction and detachment whose name holds the whole search, for the product database, which
 * holds no names. A faction named under one rules version is found under all of them, as the Faction filter finds it,
 * and under its family's bare book ID: the index leaves out a base edition's bare IDs, which a list moved off a retired
 * rules version keeps (`listFaction`).
 */
export function namedArmyIds(
  q: string,
  factions: readonly (Omit<IndexedFaction, 'detachments'> & {
    displayName: string
    detachments: readonly { id: string; name: string }[]
  })[],
) {
  const families = new Set(factions.filter((faction) => matchesSearch(faction.displayName, q)).map(({ id }) => editionFamilyId(id)))
  const catalogueIds = [...new Set([...factions.filter(({ id }) => families.has(editionFamilyId(id))).map(({ id }) => id), ...families])]
  const detachmentIds = [
    ...new Set(factions.flatMap((faction) => faction.detachments.filter(({ name }) => matchesSearch(name, q)).map(({ id }) => id))),
  ]
  return {
    ...(catalogueIds.length ? { namedCatalogueIds: catalogueIds.slice(0, ROSTER_DISCOVERY_MAX_SCOPE_IDS) } : {}),
    ...(detachmentIds.length ? { namedDetachmentIds: detachmentIds.slice(0, ROSTER_DISCOVERY_MAX_SCOPE_IDS) } : {}),
  }
}

/**
 * An Against filter's faction slugs as the families `PlayedArmy.against` holds, so it finds the faction under any rules
 * version. A slug the index does not know stays as it is and matches nothing.
 */
export function againstFamilies(facet: Facet, factions: readonly (IndexedFaction & { slug: string })[]): Facet {
  const family = (slug: string) => {
    const named = factions.find((faction) => faction.slug === slug)
    return named ? editionFamilyId(named.id) : slug
  }
  return { in: facet.in.map(family), out: facet.out.map(family) }
}

/**
 * Whether a list takes the chosen detachments: any of them, or, asking for all, every one chosen from its own faction, as
 * a list is one faction's. A list whose faction has none of the chosen detachments takes none of them.
 */
export function takesDetachments(
  facet: Facet | undefined,
  roster: { catalogueId: string; detachmentIds: readonly string[] },
  factions: ReadonlyMap<string, IndexedFaction>,
) {
  if (!facet?.all || !facet.in.length) return facetMatches(facet, roster.detachmentIds)
  const offered = new Set(factions.get(roster.catalogueId)?.detachments?.map(({ id }) => id))
  const own = facet.in.filter((id) => offered.has(id))
  return own.length > 0 && facetMatches({ ...facet, in: own }, roster.detachmentIds)
}

/** Whether a roster, read against current IDs, is inside the filter. */
export function inDiscoveryScope(
  roster: { catalogueId: string; familyId?: string; detachmentIds: readonly string[] },
  filter: ArmyFilter,
  factions: ReadonlyMap<string, IndexedFaction>,
) {
  const faction = factions.get(roster.catalogueId)
  return (
    facetMatches(filter.faction, [listFamilyId(roster)]) &&
    facetMatches(filter.rules, faction ? [rulesVersionStatus(faction) ?? ''] : []) &&
    takesDetachments(filter.detachment, roster, factions)
  )
}

/** The facets a discovery tab can say how many of its lists fall under, keyed by the values its filters send. */
export const DISCOVERY_COUNT_FACETS = ['faction', 'detachment', 'rules', 'size', 'disposition', 'owner', 'result', 'against'] as const
export type DiscoveryCounts = Partial<Record<(typeof DISCOVERY_COUNT_FACETS)[number], Record<string, number>>>

/**
 * How many lists a tab holds under each value of each facet, over the whole tab rather than what its filters leave.
 *
 * Read against current IDs, as `inDiscoveryScope` reads them, so a count agrees with what choosing it finds: factions
 * by family, rules by status. `count` stands for that many identical lists.
 */
export function discoveryCounts(
  lists: Iterable<{
    catalogueId: string
    familyId?: string
    detachmentIds: readonly string[]
    limit: number
    disposition: string | null
    ownerId?: string
    result?: string
    /** The families of the factions it played against. */
    against?: readonly string[]
    count?: number
  }>,
  factions: ReadonlyMap<string, IndexedFaction>,
): DiscoveryCounts {
  const counts: Required<DiscoveryCounts> = {
    faction: {},
    detachment: {},
    rules: {},
    size: {},
    disposition: {},
    owner: {},
    result: {},
    against: {},
  }
  const add = (facet: keyof DiscoveryCounts, values: Iterable<string>, count: number) => {
    for (const value of new Set(values)) counts[facet][value] = (counts[facet][value] ?? 0) + count
  }
  for (const list of lists) {
    const count = list.count ?? 1
    const faction = factions.get(list.catalogueId)
    add('faction', [listFamilyId(list)], count)
    add('detachment', list.detachmentIds, count)
    add('rules', faction ? [rulesVersionStatus(faction) ?? ''].filter(Boolean) : [], count)
    add('size', [String(list.limit)], count)
    add('disposition', list.disposition ? [list.disposition] : [], count)
    add('owner', list.ownerId ? [list.ownerId] : [], count)
    add('result', list.result ? [list.result] : [], count)
    add('against', list.against ?? [], count)
  }
  return Object.fromEntries(Object.entries(counts).filter(([, values]) => Object.keys(values).length))
}
