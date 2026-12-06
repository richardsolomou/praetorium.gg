import { z } from 'zod'
import { listFamilyId } from './catalogueEdition'
import { facetActive, facetMatches, facetSchema, periodBounds, periodFields, withinPeriod, type Facet } from './listFilter'
import { ROSTER_POINTS_BANDS, rosterDiscoveryFilterSchema } from './rosterDiscovery'
import { rulesVersionStatus, takesDetachments } from './rosterDiscoveryScope'
import { unitValues, type FieldedUnit } from './fieldedUnits'

type DiscoverSource = 'community' | 'played' | 'tournament'

/** Every filter Discover offers, read the way its three feeds read them: factions and opponents as families. */
export const discoverCountsSchema = rosterDiscoveryFilterSchema.extend({
  source: facetSchema,
  result: facetSchema,
  against: facetSchema,
  placing: facetSchema,
  players: facetSchema,
  ...periodFields,
})
export type DiscoverCountsFilter = z.output<typeof discoverCountsSchema>

export const DISCOVER_COUNT_FACETS = [
  'source',
  'faction',
  'detachment',
  'unit',
  'rules',
  'size',
  'disposition',
  'legality',
  'points',
  'result',
  'against',
  'placing',
  'players',
] as const
type CountFacet = (typeof DISCOVER_COUNT_FACETS)[number]
export type DiscoverCounts = Partial<Record<CountFacet, Record<string, number>>>

/** One list any of Discover's feeds could show, with what each filter reads from it. */
export type DiscoverRow = {
  source: DiscoverSource
  catalogueId: string
  /** The family a history reader read for a list it keeps the stored book of (`listFamilyId`). */
  familyId?: string
  detachmentIds: readonly string[]
  /** Its units, by the datasheet IDs it stores. */
  units: readonly FieldedUnit[]
  limit: number
  disposition: string | null
  points: number | null
  problem: string | null
  result?: string
  /** Opposing faction families. */
  against?: readonly string[]
  placing?: number
  /** `tournamentEventSize`. */
  players?: string
  /** Only a battle has a date the period filter reads. */
  playedAt?: number
  /** Whether the search box's words find it, read as its own feed reads them. */
  matches: (q: string) => boolean
}

/**
 * The filters a battle's army is read under only from its stored summary. One with no points has none yet, since no
 * summary is stored without them, so what it holds under these is unknown, not empty.
 */
const PRICED_FACETS: ReadonlySet<CountFacet> = new Set(['unit', 'points', 'legality'])

type IndexedFaction = Parameters<typeof rulesVersionStatus>[0] & { id: string; detachments?: readonly { id: string }[] }

function valuesOf(
  row: DiscoverRow,
  facet: CountFacet,
  factions: ReadonlyMap<string, IndexedFaction>,
  unit: Facet | undefined,
): readonly string[] {
  switch (facet) {
    case 'source':
      return [row.source]
    case 'faction':
      return [listFamilyId(row)]
    case 'detachment':
      return row.detachmentIds
    // A loadout is no value a list carries, so only the ones asked for are counted.
    case 'unit':
      return unitValues(row.units, unit)
    case 'rules': {
      const faction = factions.get(row.catalogueId)
      return faction ? [rulesVersionStatus(faction) ?? ''] : []
    }
    case 'size':
      return [String(row.limit)]
    case 'disposition':
      return row.disposition ? [row.disposition] : []
    // A list the current data could not price is in no band and neither legal nor illegal.
    case 'legality':
      return row.points === null ? [] : [row.problem ?? 'legal']
    case 'points': {
      const { points } = row
      return points === null ? [] : [ROSTER_POINTS_BANDS.find((band) => points < band.below)!.value]
    }
    case 'result':
      return row.result ? [row.result] : []
    case 'against':
      return row.against ?? []
    case 'placing':
      return row.placing ? [String(row.placing)] : []
    case 'players':
      return row.players ? [row.players] : []
  }
}

type Values = Record<CountFacet, readonly string[]>

/** Whether a row is inside one filter, reading detachments a faction at a time as the feeds do. */
function fits(
  row: DiscoverRow,
  values: Values,
  facet: CountFacet,
  chosen: Facet | undefined,
  factions: ReadonlyMap<string, IndexedFaction>,
) {
  // An unpriced army fails these filters whichever way they are set, as one excluding a value could still hold it.
  if (row.source === 'played' && row.points === null && PRICED_FACETS.has(facet) && facetActive(chosen)) return false
  return facet === 'detachment' ? takesDetachments(chosen, row, factions) : facetMatches(chosen, values[facet])
}

/**
 * How many lists each value of each filter would leave, beside every other filter in use. A value of a filter asking for
 * any of its choices counts on its own; one asking for all of them counts with those already chosen.
 */
export function discoverCounts(
  rows: readonly DiscoverRow[],
  filter: DiscoverCountsFilter,
  factions: ReadonlyMap<string, IndexedFaction>,
  now: number,
): DiscoverCounts {
  const bounds = periodBounds(filter, now)
  // Each row is read once: what every filter sees in it, and the one filter, if any, that rules it out. A row two filters
  // rule out counts under none of them.
  const read = rows.flatMap((row) => {
    if ((row.playedAt !== undefined && !withinPeriod(row.playedAt, bounds)) || (filter.q && !row.matches(filter.q))) return []
    const values = Object.fromEntries(DISCOVER_COUNT_FACETS.map((facet) => [facet, valuesOf(row, facet, factions, filter.unit)])) as Values
    const failing = DISCOVER_COUNT_FACETS.filter((facet) => !fits(row, values, facet, filter[facet], factions))
    return failing.length > 1 ? [] : [{ row, values, failing: failing[0] }]
  })
  return Object.fromEntries(
    DISCOVER_COUNT_FACETS.map((facet) => {
      const own: Facet | undefined = filter[facet]
      const tally: Record<string, number> = {}
      for (const { row, values, failing } of read) {
        if (failing && failing !== facet) continue
        for (const value of new Set(values[facet])) {
          const chosen = own?.all ? { ...own, in: [...own.in, value] } : { in: [value], out: own?.out ?? [] }
          if (fits(row, values, facet, chosen, factions)) tally[value] = (tally[value] ?? 0) + 1
        }
      }
      return [facet, tally]
    }),
  )
}
