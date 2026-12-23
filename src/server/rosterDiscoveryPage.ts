import type { z } from 'zod'
import type { rosterDiscoverySchema } from '../contracts/schemas'
import { facetActive } from '../core/listFilter'
import {
  fieldsUnits,
  matchesRosterAssessment,
  rosterAssessmentFilterActive,
  ROSTER_DISCOVERY_MAX_PAGE_SIZE,
  ROSTER_DISCOVERY_PAGE_SIZE,
  spendsItsPoints,
} from '../core/rosterDiscovery'
import { discoveryScope, inDiscoveryScope, namedArmyIds } from '../core/rosterDiscoveryScope'
import { fieldsLoadout, loadoutFilterActive } from '../core/fieldedUnits'
import { listedEntriesOf } from '../core/listedUnits'
import { app } from './app'
import { listedFactions } from './listFactions'
import { withRosterEngagement } from './rosterEngagement'
import { currentPriceRevisions, rosterPricesFor } from './storedRosterPrices'

/** How many full pages a filter the database cannot answer reads at most in one go; a legality or points filter prices every roster the first time. */
const NARROWED_DISCOVERY_READS = 4

/** One page of the rosters an audience holds, each priced and checked against the current data. */
export async function discoverRosterPage(
  { audience, sort, before, includeEngagement, discover, ...filter }: z.output<typeof rosterDiscoverySchema>,
  viewerId: string | null,
) {
  const instance = app()
  const factions = (await instance.factionIndexFor())?.factions ?? []
  const indexed = await listedFactions(factions)
  const scope = discoveryScope(filter, indexed)
  if (!scope || (audience === 'friends' && !viewerId)) return { rosters: [], total: 0, nextCursor: null }
  const namedOwnerIds = filter.q ? await instance.service.rosterService.ownerIdsNamed(filter.q, viewerId) : []
  const assessed = rosterAssessmentFilterActive(filter) || loadoutFilterActive(filter)
  // The Discover tab shows only lists that spend their points; every other reader of public rosters sees them all.
  const pointsKept = audience === 'public' && discover === true
  // The database leaves out every list whose stored price is outside the range; one with none is checked here.
  const inPointsRangeUnder = pointsKept ? await currentPriceRevisions() : undefined
  const narrowed = assessed || facetActive(filter.unit) || filter.detachment?.all === true
  const request = (at: typeof before, walked: number) => ({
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
    // A range read that came back short reads on in full batches, as many lists a time as a narrowed read.
    limit: narrowed || walked > 0 ? ROSTER_DISCOVERY_MAX_PAGE_SIZE : ROSTER_DISCOVERY_PAGE_SIZE,
    inPointsRangeUnder,
  })
  const found = []
  let total: number | null = null
  let cursor = before
  // A list without a stored price that falls outside the range leaves a page short, so the range reads on to fill it.
  for (let walked = 0; walked < (narrowed || pointsKept ? NARROWED_DISCOVERY_READS : 1); walked++) {
    const page = await instance.service.rosterService.discoverRosters(request(cursor, walked))
    const shown = page.rosters.filter(
      ({ summary, priceable }) =>
        inDiscoveryScope(summary, filter, indexed) &&
        fieldsUnits(
          filter.unit,
          priceable.picks.map((pick) => pick.entryId),
          listedEntriesOf(indexed, summary),
        ),
    )
    // A loadout filter reads each unit's loadout, which only pricing gives.
    const loadouts = loadoutFilterActive(filter)
    const prices = await rosterPricesFor(
      shown.map(({ priceable, owner }) => ({ ...priceable, userId: owner.id })),
      viewerId,
      (_roster, stored) => loadouts || !stored,
    )
    for (const [index, { summary, owner, priceable }] of shown.entries()) {
      const { points, problem, assessment } = prices[index]!
      if (pointsKept && !spendsItsPoints(points, summary)) continue
      if (
        matchesRosterAssessment(filter, { points, problem }) &&
        (!loadouts || fieldsLoadout(filter, assessment!.fielded, listedEntriesOf(indexed, summary)))
      )
        found.push({ priceable, entry: { roster: summary, owner, points, problem } })
    }
    // A count of what the database found would include rosters this filter or the range then drops.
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
