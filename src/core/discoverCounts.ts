import { z } from 'zod'
import { currentEntryId, currentCatalogueFamilyId } from './retiredCatalogueIds'
import { facetMatches, facetSchema, periodBounds, periodFields, withinPeriod, type Facet } from './listFilter'
import { ROSTER_POINTS_BANDS, rosterDiscoveryFilterSchema } from './rosterDiscovery'
import { rulesVersionStatus, takesDetachments } from './rosterDiscoveryScope'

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
  detachmentIds: readonly string[]
  /** Datasheet IDs as the list saved them; read as current ones. */
  entryIds: readonly string[]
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

type IndexedFaction = Parameters<typeof rulesVersionStatus>[0] & { id: string; detachments?: readonly { id: string }[] }

function valuesOf(row: DiscoverRow, facet: CountFacet, factions: ReadonlyMap<string, IndexedFaction>): readonly string[] {
  switch (facet) {
    case 'source':
      return [row.source]
    case 'faction':
      return [currentCatalogueFamilyId(row.catalogueId)]
    case 'detachment':
      return row.detachmentIds
    case 'unit':
      return row.entryIds.map((id) => currentEntryId(id, row.catalogueId))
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

/** Whether a row is inside one filter, reading detachments a faction at a time as the feeds do. */
function fits(row: DiscoverRow, facet: CountFacet, chosen: Facet | undefined, factions: ReadonlyMap<string, IndexedFaction>) {
  return facet === 'detachment' ? takesDetachments(chosen, row, factions) : facetMatches(chosen, valuesOf(row, facet, factions))
}

/** Whether a row is inside every filter but `except`'s. */
function matches(
  row: DiscoverRow,
  filter: DiscoverCountsFilter,
  factions: ReadonlyMap<string, IndexedFaction>,
  now: number,
  except?: CountFacet,
) {
  return (
    DISCOVER_COUNT_FACETS.every((facet) => facet === except || fits(row, facet, filter[facet], factions)) &&
    (row.playedAt === undefined || withinPeriod(row.playedAt, periodBounds(filter, now))) &&
    (!filter.q || row.matches(filter.q))
  )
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
  return Object.fromEntries(
    DISCOVER_COUNT_FACETS.map((facet) => {
      const own: Facet | undefined = filter[facet]
      const tally: Record<string, number> = {}
      for (const row of rows) {
        if (!matches(row, filter, factions, now, facet)) continue
        for (const value of new Set(valuesOf(row, facet, factions))) {
          const chosen = own?.all ? { ...own, in: [...own.in, value] } : { in: [value], out: own?.out ?? [] }
          if (fits(row, facet, chosen, factions)) tally[value] = (tally[value] ?? 0) + 1
        }
      }
      return [facet, tally]
    }),
  )
}
