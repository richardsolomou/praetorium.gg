import { z } from 'zod'
import { detachmentIds } from './savedRoster'
import { compareRosters, ROSTER_SORTS } from './rosterSort'
import { facetActive, facetMatches, facetSchema, periodFields, type Facet } from './listFilter'
import { matchesSearch } from './text'
import { isLoadout } from './fieldedUnits'
import { unitEntryIds, type ListedEntries } from './listedUnits'
import { pointsBudgetOf } from './battleFormat'
import { priceRevisionsSchema } from './storedRosterPrices'

export const ROSTER_DISCOVERY_PAGE_SIZE = 24
export const ROSTER_DISCOVERY_MAX_PAGE_SIZE = 50
export const ROSTER_DISCOVERY_MAX_SCOPE_IDS = 1_000

/**
 * From 90% of its points cap, so half-built lists stay out, to 10% over it, so lists today's points pushed past their size
 * do too; tournament lists and fielded armies skip this, as they were played as they stood.
 */
export function spendsItsPoints(points: number | null, army: { limit: number; pointsBudget?: number | null }) {
  if (points === null) return false
  const cap = pointsBudgetOf(army)
  // In tenths, so a share never lands a whisker off by floating point.
  return points * 10 >= cap * 9 && points * 10 <= cap * 11
}

export const ROSTER_AUDIENCES = ['public', 'friends'] as const
export type RosterAudience = (typeof ROSTER_AUDIENCES)[number]

export const RULES_VERSION_STATUSES = ['current', 'archived', 'preview'] as const
export type RulesVersionStatus = (typeof RULES_VERSION_STATUSES)[number]

export const ROSTER_DISCOVERY_ID_MAX_LENGTH = 128
export const ROSTER_DISCOVERY_CURSOR_NAME_MAX_LENGTH = 1_000
const id = z.string().min(1).max(ROSTER_DISCOVERY_ID_MAX_LENGTH)

/** `at` is the update time; the defaults read a cursor from a web build that paged only by update time. */
export const rosterDiscoveryCursorSchema = z.object({
  at: z.number().int().nonnegative(),
  id,
  name: z.string().max(ROSTER_DISCOVERY_CURSOR_NAME_MAX_LENGTH).default(''),
  limit: z.number().int().nonnegative().default(0),
  createdAt: z.number().int().nonnegative().default(0),
})
export type RosterDiscoveryCursor = z.infer<typeof rosterDiscoveryCursorSchema>

const rosterFacets = {
  /** Faction families (`editionFamilyId`). */
  faction: facetSchema,
  detachment: facetSchema,
  /** `RULES_VERSION_STATUSES`. */
  rules: facetSchema,
  size: facetSchema,
  disposition: facetSchema,
  /** Known only once a roster is priced, so these two narrow what the database returned. */
  legality: facetSchema,
  points: facetSchema,
  /** Current datasheet IDs; the database holds no picks, so this too narrows what it returned. */
  unit: facetSchema,
}

export const ROSTER_SEARCH_MAX_LENGTH = 80
const q = z.string().trim().min(1).max(ROSTER_SEARCH_MAX_LENGTH).optional()

export const rosterDiscoveryFilterSchema = z.strictObject({ q, ...rosterFacets, owner: facetSchema })
export type RosterDiscoveryFilter = z.infer<typeof rosterDiscoveryFilterSchema>

export const playedArmyFilterSchema = z.strictObject({
  q,
  ...rosterFacets,
  result: facetSchema,
  /** Faction slugs, of any rules version; the server reads them as families (`againstFamilies`). */
  against: facetSchema,
  ...periodFields,
})
export type PlayedArmyFilter = z.infer<typeof playedArmyFilterSchema>

export const ROSTER_POINTS_BANDS = [
  { value: 'under-1000', label: 'Under 1,000', below: 1_000 },
  { value: '1000-1499', label: '1,000 to 1,499', below: 1_500 },
  { value: '1500-1999', label: '1,500 to 1,999', below: 2_000 },
  { value: '2000-plus', label: '2,000 or more', below: Infinity },
] as const

/**
 * Reads the datasheet IDs lists store, by any ID its book names the unit by (`listedAs`); a loadout filter waits for the
 * list's price (`fieldsLoadout`).
 */
export const fieldsUnits = (unit: Facet | undefined, entryIds: readonly string[], listedAs?: ListedEntries) =>
  [...(unit?.in ?? []), ...(unit?.out ?? [])].some(isLoadout) ||
  facetMatches(
    unit,
    entryIds.flatMap((entryId) => unitEntryIds(entryId, listedAs)),
  )

type RosterAssessmentFilter = { legality?: Facet; points?: Facet }

export const rosterAssessmentFilterActive = (filter: RosterAssessmentFilter) => facetActive(filter.legality) || facetActive(filter.points)

/** A roster the current data could not price is in no band and neither legal nor illegal, so only an exclusion lets it through. */
export function rosterAssessmentValues({ points, problem }: { points: number | null; problem: string | null }) {
  if (points === null) return { legality: [], points: [] }
  return { legality: [problem ?? 'legal'], points: [ROSTER_POINTS_BANDS.find((band) => points < band.below)!.value] }
}

export function matchesRosterAssessment(filter: RosterAssessmentFilter, assessment: { points: number | null; problem: string | null }) {
  const values = rosterAssessmentValues(assessment)
  return facetMatches(filter.legality, values.legality) && facetMatches(filter.points, values.points)
}

/** Asks by saved IDs; `public` leaves out the viewer's own rosters and `friends` holds only accepted friends'. */
export const rosterDiscoveryQuerySchema = z.strictObject({
  audience: z.enum(ROSTER_AUDIENCES).default('public'),
  viewerId: id.nullable().default(null),
  sort: z.enum(ROSTER_SORTS).default('updated-desc'),
  catalogueIds: z.array(id).max(ROSTER_DISCOVERY_MAX_SCOPE_IDS).nullable(),
  detachmentIds: z.array(id).max(ROSTER_DISCOVERY_MAX_SCOPE_IDS).nullable(),
  excludedDetachmentIds: z.array(id).max(ROSTER_DISCOVERY_MAX_SCOPE_IDS).optional(),
  sizes: facetSchema,
  dispositions: facetSchema,
  owners: facetSchema,
  /** Matches a roster's name, or any roster of a named owner, faction or detachment, whose names this database does not hold. */
  q,
  namedOwnerIds: z.array(id).max(ROSTER_DISCOVERY_MAX_SCOPE_IDS).optional(),
  namedCatalogueIds: z.array(id).max(ROSTER_DISCOVERY_MAX_SCOPE_IDS).optional(),
  namedDetachmentIds: z.array(id).max(ROSTER_DISCOVERY_MAX_SCOPE_IDS).optional(),
  /**
   * Leaves out rosters whose current stored price falls outside their points range (`spendsItsPoints`); one with no such
   * price stays in, for its reader to price and check.
   */
  inPointsRangeUnder: priceRevisionsSchema.optional(),
  before: rosterDiscoveryCursorSchema.nullable(),
  limit: z.number().int().min(1).max(ROSTER_DISCOVERY_MAX_PAGE_SIZE),
  /** A web build older than counts leaves it out. */
  tally: z.boolean().optional(),
})
export type RosterDiscoveryQuery = z.infer<typeof rosterDiscoveryQuerySchema>

/** Groups rosters alike in every fact the filters count by, so a count reply grows with variety rather than rosters. */
export type DiscoveryGroup = {
  catalogueId: string
  /** As saved, which can name several detachments. */
  detachmentId: string | null
  limit: number
  disposition: string | null
  ownerId: string | null
  count: number
}

/** The product database holds no owner, faction or detachment names, so its reader looks them up first (`namedArmyIds`). */
export function discoverySearch(query: Pick<RosterDiscoveryQuery, 'q' | 'namedOwnerIds' | 'namedCatalogueIds' | 'namedDetachmentIds'>) {
  const namedOwners = new Set(query.namedOwnerIds)
  const namedCatalogues = new Set(query.namedCatalogueIds)
  const namedDetachments = new Set(query.namedDetachmentIds)
  return (roster: { ownerId: string; catalogueId: string; detachmentIds: readonly string[]; name: string }) =>
    !query.q ||
    namedOwners.has(roster.ownerId) ||
    namedCatalogues.has(roster.catalogueId) ||
    roster.detachmentIds.some((detachment) => namedDetachments.has(detachment)) ||
    matchesSearch(roster.name, query.q)
}

/** Only Public is consent to be listed, so unlisted rosters never appear; only `limit + 1` rows are held at once. */
export function discoveryPage<
  T extends {
    id: string
    userId: string
    name: string
    limit: number
    visibility: string
    catalogueId: string
    detachmentId?: string | null
    disposition?: string | null
    createdAt: number
    updatedAt: number
  },
>(rows: Iterable<T>, query: RosterDiscoveryQuery, friendIds: ReadonlySet<string> = new Set()) {
  const catalogues = query.catalogueIds && new Set(query.catalogueIds)
  const detachments = query.detachmentIds && new Set(query.detachmentIds)
  const excludedDetachments = new Set(query.excludedDetachmentIds)
  const found = discoverySearch(query)
  const order = compareRosters(query.sort)
  const { before } = query
  const after = before && { id: before.id, name: before.name, limit: before.limit, createdAt: before.createdAt, updatedAt: before.at }
  const kept: T[] = []
  const tally = new Map<string, DiscoveryGroup>()
  let total = 0
  for (const row of rows) {
    if (row.visibility !== 'public') continue
    if (query.audience === 'friends' ? !friendIds.has(row.userId) : row.userId === query.viewerId) continue
    if (query.tally) {
      const group = {
        catalogueId: row.catalogueId,
        detachmentId: row.detachmentId ?? null,
        limit: row.limit,
        disposition: row.disposition ?? null,
        // Only a friends tab filters by whose list it is, so only it is told.
        ownerId: query.audience === 'friends' ? row.userId : null,
      }
      const key = JSON.stringify(Object.values(group))
      const held = tally.get(key)
      if (held) held.count += 1
      else tally.set(key, { ...group, count: 1 })
    }
    if (catalogues && !catalogues.has(row.catalogueId)) continue
    if (detachments && !detachmentIds(row.detachmentId).some((saved) => detachments.has(saved))) continue
    if (detachmentIds(row.detachmentId).some((saved) => excludedDetachments.has(saved))) continue
    if (!facetMatches(query.sizes, [String(row.limit)])) continue
    if (!facetMatches(query.dispositions, row.disposition ? [row.disposition] : [])) continue
    if (!facetMatches(query.owners, [row.userId])) continue
    if (
      query.q &&
      !found({ ownerId: row.userId, catalogueId: row.catalogueId, detachmentIds: detachmentIds(row.detachmentId), name: row.name })
    )
      continue
    total += 1
    // A cursor from a build that paged only by update time carries no name, so its own roster is matched by ID.
    if (after && (row.id === after.id || order(row, after) <= 0)) continue
    if (kept.length > query.limit && order(row, kept.at(-1)!) >= 0) continue
    kept.push(row)
    kept.sort(order)
    if (kept.length > query.limit + 1) kept.pop()
  }
  const shown = kept.slice(0, query.limit)
  const last = shown.at(-1)
  return {
    rows: shown,
    /** Across all pages. */
    total,
    ...(query.tally ? { groups: [...tally.values()] } : {}),
    nextCursor:
      kept.length > query.limit && last
        ? { at: last.updatedAt, id: last.id, name: last.name, limit: last.limit, createdAt: last.createdAt }
        : null,
  }
}
