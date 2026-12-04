import type { z } from 'zod'
import type { rosterDiscoverySchema } from '../contracts/schemas'
import { byId } from '../core/collections'
import { facetActive } from '../core/listFilter'
import {
  fieldsUnits,
  matchesRosterAssessment,
  rosterAssessmentFilterActive,
  ROSTER_DISCOVERY_MAX_EXCLUDED_IDS,
  ROSTER_DISCOVERY_MAX_PAGE_SIZE,
  ROSTER_DISCOVERY_PAGE_SIZE,
  spendsItsPoints,
} from '../core/rosterDiscovery'
import { discoveryScope, inDiscoveryScope, namedArmyIds } from '../core/rosterDiscoveryScope'
import { fieldsLoadout, loadoutFilterActive } from '../core/fieldedUnits'
import { app } from './app'
import { cachedRosterAssessmentsFor } from './rosterPrices'
import { withRosterEngagement } from './rosterEngagement'
import { rostersOutsidePointsRange } from './discoverIndex'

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
  // The lists the last read of every public roster found outside the range are left out by the database, so a page fills
  // from one read; only when there are too many to name does the page read on, checking each roster as it goes.
  const outside = pointsKept ? await rostersOutsidePointsRange() : null
  const excludedIds = outside && outside.size <= ROSTER_DISCOVERY_MAX_EXCLUDED_IDS ? [...outside].sort() : null
  const narrowed = assessed || (pointsKept && !excludedIds) || facetActive(filter.unit) || filter.detachment?.all === true
  const found = []
  let total: number | null = null
  let cursor = before
  for (let walked = 0; walked < (narrowed ? NARROWED_DISCOVERY_READS : 1); walked++) {
    const page = await instance.service.rosterService.discoverRosters({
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
      before: cursor,
      limit: narrowed ? ROSTER_DISCOVERY_MAX_PAGE_SIZE : ROSTER_DISCOVERY_PAGE_SIZE,
      ...(excludedIds ? { excludedIds } : {}),
    })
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
    // A roster saved since the last read of every public one is checked here, and a page that drops one cannot be counted.
    let dropped = false
    for (const [index, { summary, owner, priceable }] of shown.entries()) {
      const { points, verdict, fielded } = assessments[index]!
      if (pointsKept && !spendsItsPoints(points, summary)) {
        dropped = true
        continue
      }
      if (matchesRosterAssessment(filter, { points, problem: verdict.problem }) && fieldsLoadout(filter, priceable.catalogueId, fielded))
        found.push({ priceable, entry: { roster: summary, owner, points, problem: verdict.problem } })
    }
    // A count of what the database found would include rosters this filter then drops.
    total = narrowed || dropped ? null : page.total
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
