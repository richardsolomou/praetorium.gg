import { z } from 'zod'
import { listFamilyId } from './catalogueEdition'
import { addFacetCounts, addTallies, countFacets, countFacetsOutOf, type FacetCounting } from './facetCounts'
import {
  facetActive,
  facetMatches,
  facetSchema,
  periodBounds,
  periodFields,
  withinPeriod,
  type Facet,
  type PeriodFilter,
} from './listFilter'
import { playedArmyFilterSchema, ROSTER_POINTS_BANDS, rosterDiscoveryFilterSchema } from './rosterDiscovery'
import { rulesVersionStatus, takesDetachments } from './rosterDiscoveryScope'
import { unitValues, type FieldedUnit } from './fieldedUnits'
import { listedEntriesOf, type ListedEntries } from './listedUnits'

type DiscoverSource = 'community' | 'played' | 'tournament'

/** Every filter Discover offers, read the way its three feeds read them: factions and opponents as families. */
export const discoverCountsSchema = rosterDiscoveryFilterSchema.extend({
  source: facetSchema,
  result: facetSchema,
  against: facetSchema,
  record: facetSchema,
  players: facetSchema,
  ...periodFields,
})
export type DiscoverCountsFilter = z.output<typeof discoverCountsSchema>

/** What the Friends, Public and Played tabs count under: the filter each tab's own feed reads. */
export const rosterViewCountsSchema = z.discriminatedUnion('view', [
  rosterDiscoveryFilterSchema.extend({ view: z.enum(['friends', 'public']) }),
  playedArmyFilterSchema.extend({ view: z.literal('played') }),
])
export type RosterViewCountsFilter = z.output<typeof rosterViewCountsSchema>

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
  'record',
  'players',
] as const
type CountFacet = (typeof DISCOVER_COUNT_FACETS)[number]
export type DiscoverCounts = Partial<Record<CountFacet, Record<string, number>>> & {
  /** How many lists each filter's counts are out of; a server from before shares sends none. */
  outOf?: Partial<Record<CountFacet, number>>
}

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
  /** A tournament list's `recordBand`. */
  record?: readonly string[]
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
const unread = (row: DiscoverRow, facet: CountFacet) => row.source === 'played' && row.points === null && PRICED_FACETS.has(facet)

type IndexedFaction = Parameters<typeof rulesVersionStatus>[0] & {
  id: string
  detachments?: readonly { id: string }[]
  listedAs?: ListedEntries
}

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
      return unitValues(row.units, unit, listedEntriesOf(factions, row))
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
    case 'record':
      return row.record ?? []
    case 'players':
      return row.players ? [row.players] : []
  }
}

/** Whether a row is inside one filter, reading detachments a faction at a time as the feeds do. */
function fits(
  row: DiscoverRow,
  facet: CountFacet,
  chosen: Facet | undefined,
  values: readonly string[],
  factions: ReadonlyMap<string, IndexedFaction>,
) {
  // An unpriced army fails these filters whichever way they are set, as one excluding a value could still hold it.
  if (unread(row, facet) && facetActive(chosen)) return false
  return facet === 'detachment' ? takesDetachments(chosen, row, factions) : facetMatches(chosen, values)
}

/** The lists a search and period keep, as every feed reads them before its filters. */
function searched<Row extends DiscoverRow>(rows: readonly Row[], filter: PeriodFilter & { q?: string }, now: number) {
  const bounds = periodBounds(filter, now)
  return rows.filter((row) => (row.playedAt === undefined || withinPeriod(row.playedAt, bounds)) && (!filter.q || row.matches(filter.q)))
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
  const read = searched(rows, filter, now)
  // Every fact a Discover row holds is known, so every filter gets a count.
  const counting: FacetCounting<DiscoverRow, CountFacet> = {
    keys: DISCOVER_COUNT_FACETS,
    chosen: filter,
    valuesOf: (row, facet) => valuesOf(row, facet, factions, filter.unit),
    fits: (row, facet, chosen, values) => fits(row, facet, chosen, values, factions),
    unread,
  }
  const { counts, outOf } = countFacetsOutOf(read, counting)
  // Asked for all of its Detachments, each faction's lists answer only to its own, so across factions the total holds the
  // lists of one while the counts hold every faction's: no one total to share by.
  if (filter.detachment?.all && filter.detachment.in.length && filter.faction?.in.length !== 1) delete outOf.detachment
  return { ...counts, outOf }
}

/** The `discoverCounts` of all rows from those of separate slices of them, counted under one filter. */
export const addDiscoverCounts = (slices: readonly DiscoverCounts[]): DiscoverCounts => ({
  ...addFacetCounts(DISCOVER_COUNT_FACETS, slices),
  outOf: addTallies(slices.map(({ outOf = {} }) => outOf)),
})

const VIEW_FACETS = ['faction', 'detachment', 'unit', 'rules', 'size', 'disposition', 'legality', 'points'] as const

/** The filters each of the Friends, Public and Played tabs counts, as Discover counts them, with a friend's lists by whose they are. */
const ROSTER_VIEW_COUNT_FACETS = {
  public: VIEW_FACETS,
  friends: [...VIEW_FACETS, 'owner'],
  played: [...VIEW_FACETS, 'result', 'against'],
} as const
type ViewFacet = (typeof ROSTER_VIEW_COUNT_FACETS)[RosterViewCountsFilter['view']][number]
export type RosterViewCounts = Partial<Record<ViewFacet, Record<string, number>>>

/**
 * How many lists each value of each filter of a Friends, Public or Played tab would leave beside its other filters, as
 * `discoverCounts` counts. Unlike Discover, a tab's own feed prices a battle's army that has no stored summary when a
 * filter needs it, so that army's price, legality and units are unknown here rather than none: a filter reading them has
 * no count, and while one is in use neither has any other. Most such armies wait for the summaries job, but one on a
 * version with no prices revision, or one that cannot be priced, is never stored, so it stays unknown for good.
 */
export function rosterViewCounts(
  rows: readonly (DiscoverRow & { ownerId?: string })[],
  filter: RosterViewCountsFilter,
  factions: ReadonlyMap<string, IndexedFaction>,
  now: number,
): RosterViewCounts {
  const keys: readonly ViewFacet[] = ROSTER_VIEW_COUNT_FACETS[filter.view]
  return countFacets(searched(rows, filter, now), {
    keys,
    chosen: filter,
    valuesOf: (row, facet) => {
      if (facet === 'owner') return row.ownerId ? [row.ownerId] : []
      // A battle's army with no stored summary (`readPlayed`) is priced only by the feed that reads it.
      if (unread(row, facet)) return undefined
      return valuesOf(row, facet, factions, filter.unit)
    },
    fits: (row, facet, chosen, values) => (facet === 'detachment' ? takesDetachments(chosen, row, factions) : facetMatches(chosen, values)),
  })
}

/** The `rosterViewCounts` of all rows from those of separate slices of them, counted under one filter. */
export const addRosterViewCounts = (view: RosterViewCountsFilter['view'], slices: readonly RosterViewCounts[]): RosterViewCounts =>
  addFacetCounts<ViewFacet>(ROSTER_VIEW_COUNT_FACETS[view], slices)
