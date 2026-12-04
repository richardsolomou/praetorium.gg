import type { z } from 'zod'
import type { rosterDiscoverySchema } from '../contracts/schemas'
import { byId } from '../core/collections'
import { facetActive } from '../core/listFilter'
import {
  fieldsUnits,
  matchesRosterAssessment,
  rosterAssessmentFilterActive,
  ROSTER_DISCOVERY_MAX_EXCLUDED,
  ROSTER_DISCOVERY_CURSOR_NAME_MAX_LENGTH,
  ROSTER_DISCOVERY_ID_MAX_LENGTH,
  ROSTER_DISCOVERY_MAX_REQUEST,
  ROSTER_DISCOVERY_MAX_PAGE_SIZE,
  ROSTER_DISCOVERY_PAGE_SIZE,
  spendsItsPoints,
} from '../core/rosterDiscovery'
import { discoveryScope, inDiscoveryScope, namedArmyIds } from '../core/rosterDiscoveryScope'
import { fieldsLoadout, loadoutFilterActive } from '../core/fieldedUnits'
import { app } from './app'
import { cachedRosterAssessmentsFor } from './rosterPrices'
import { withRosterEngagement } from './rosterEngagement'
import { heldVersionsOutsidePointsRange } from './discoverIndex'

/** How many full pages a filter the database cannot answer reads at most in one go; a legality or points filter prices every roster the first time. */
const NARROWED_DISCOVERY_READS = 4

/** One page of the rosters an audience holds, each priced and checked against the current data. */
export async function discoverRosterPage(
  { audience, sort, before, includeEngagement, discover, ...filter }: z.output<typeof rosterDiscoverySchema>,
  viewerId: string | null,
) {
  const instance = app()
  const factions = (await instance.factionIndexFor())?.factions ?? []
  const scope = discoveryScope(filter, factions)
  if (!scope || (audience === 'friends' && !viewerId)) return { rosters: [], total: 0, nextCursor: null }
  const namedOwnerIds = filter.q ? await instance.service.rosterService.ownerIdsNamed(filter.q, viewerId) : []
  const indexed = byId(factions)
  const assessed = rosterAssessmentFilterActive(filter) || loadoutFilterActive(filter)
  // The Discover tab shows only lists that spend their points; every other reader of public rosters sees them all.
  const pointsKept = audience === 'public' && discover === true
  // The roster versions the last finished read of every public roster found outside the range are left out by the
  // database, so a page fills from one read. Before that read has finished, or past the cap, the page reads on instead,
  // checking each roster as it goes; it never waits for the read.
  const outside = pointsKept ? heldVersionsOutsidePointsRange() : null
  const narrowedBy = assessed || facetActive(filter.unit) || filter.detachment?.all === true
  const request = (at: typeof before, limit: number, excludedVersions?: string[]) => ({
    ...scope,
    sizes: filter.size,
    dispositions: filter.disposition,
    owners: filter.owner,
    q: filter.q,
    namedOwnerIds,
    ...(filter.q ? namedArmyIds(filter.q, factions) : {}),
    audience,
    viewerId,
    sort,
    before: at,
    limit,
    ...(excludedVersions ? { excludedVersions } : {}),
  })
  const candidate = outside && outside.size <= ROSTER_DISCOVERY_MAX_EXCLUDED ? [...outside].sort() : null
  // The whole request is measured as it is sent, escaping and the other filters included, with the widest cursor a later
  // page could carry: a schema-sized ID and name whose every character JSON escapes.
  const widestCursor = {
    at: Number.MAX_SAFE_INTEGER,
    id: '\u0000'.repeat(ROSTER_DISCOVERY_ID_MAX_LENGTH),
    name: '\u0000'.repeat(ROSTER_DISCOVERY_CURSOR_NAME_MAX_LENGTH),
    limit: Number.MAX_SAFE_INTEGER,
    createdAt: Number.MAX_SAFE_INTEGER,
  }
  const excludedVersions =
    candidate &&
    JSON.stringify(request(widestCursor, narrowedBy ? ROSTER_DISCOVERY_MAX_PAGE_SIZE : ROSTER_DISCOVERY_PAGE_SIZE, candidate)).length <=
      ROSTER_DISCOVERY_MAX_REQUEST
      ? candidate
      : null
  const narrowed = narrowedBy || (pointsKept && !excludedVersions)
  const found = []
  let total: number | null = null
  let cursor = before
  for (let walked = 0; walked < (narrowed ? NARROWED_DISCOVERY_READS : 1); walked++) {
    const page = await instance.service.rosterService.discoverRosters(
      request(cursor, narrowed ? ROSTER_DISCOVERY_MAX_PAGE_SIZE : ROSTER_DISCOVERY_PAGE_SIZE, excludedVersions ?? undefined),
    )
    const shown = page.rosters.filter(
      ({ summary, priceable }) =>
        inDiscoveryScope(summary, filter, indexed) &&
        fieldsUnits(
          filter.unit,
          priceable.catalogueId,
          priceable.picks.map((pick) => pick.entryId),
        ),
    )
    const assessments = await cachedRosterAssessmentsFor(shown.map(({ priceable }) => priceable))
    // A roster saved since the last read of every public one is checked here.
    for (const [index, { summary, owner, priceable }] of shown.entries()) {
      const { points, verdict, fielded } = assessments[index]!
      if (pointsKept && !spendsItsPoints(points, summary)) continue
      if (matchesRosterAssessment(filter, { points, problem: verdict.problem }) && fieldsLoadout(filter, priceable.catalogueId, fielded))
        found.push({ priceable, entry: { roster: summary, owner, points, problem: verdict.problem } })
    }
    // A count of what the database found would include rosters this filter then drops.
    // The database's count would also include rosters saved since that read that the range drops on later pages.
    total = narrowed || pointsKept ? null : page.total
    cursor = page.nextCursor
    if (!cursor || found.length >= ROSTER_DISCOVERY_PAGE_SIZE) break
  }
  const last = found.length > ROSTER_DISCOVERY_PAGE_SIZE ? found[ROSTER_DISCOVERY_PAGE_SIZE - 1]!.priceable : null
  const rosters = found.slice(0, ROSTER_DISCOVERY_PAGE_SIZE).map(({ entry }) => entry)
  return {
    rosters: await withRosterEngagement(rosters, ({ roster }) => ({ source: 'community', id: roster.id }), includeEngagement === true),
    total,
    nextCursor: last ? { at: last.updatedAt, id: last.id, name: last.name, limit: last.limit, createdAt: last.createdAt } : cursor,
  }
}
