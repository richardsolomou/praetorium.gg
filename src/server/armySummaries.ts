import {
  ARMY_SUMMARIES_MAX,
  type ArmyListing,
  type ArmySummary,
  onEarlierRulesVersion,
  playedListing,
  servesListing,
  summaryRow,
} from '../core/armySummaries'
import { chunks } from '../core/collections'
import { playedPriceable } from '../core/playedArmies'
import { app } from './app'
import { cachedRosterAssessmentsFor, heldRosterAssessments } from './rosterPrices'
import { reportServerFailure } from './serverTelemetry'

type Priceable = Parameters<typeof cachedRosterAssessmentsFor>[0][number]
type PlayedArmies = Parameters<ReturnType<typeof app>['service']['battleFeedService']['playedArmyPicks']>[0]

/** Armies whose battle logs one read fetches, well under the product database's cap on battles per read. */
const PICKS_BATCH = 100

/** An army whose seat its battle's log no longer holds: there is nothing to price, so nothing is cached or stored. */
const ABSENT: ArmySummary = { points: null, problem: null, fielded: [] }

const summaryOf = ({ points, verdict, fielded }: Awaited<ReturnType<typeof cachedRosterAssessmentsFor>>[number]): ArmySummary => ({
  points,
  problem: verdict.problem,
  fielded,
})

/**
 * Each list's summary, by position. A list on the current rules version is priced, since a points update reprices it;
 * one on an earlier version reads the summary stored for its revision, so showing it never loads that version, and is
 * priced and stored only when none is. `priceable` reads what pricing needs for the lists that come to it, or null for one
 * no longer there to price.
 */
export async function armySummariesFor<T extends ArmyListing>(
  lists: readonly T[],
  priceable: (lists: T[]) => Promise<(Priceable | null)[]>,
): Promise<ArmySummary[]> {
  if (!lists.length) return []
  const summaries = (await heldRosterAssessments(lists)).map((held) => held && summaryOf(held))
  const earlier = onEarlierRulesVersion((await app().factionIndexFor())?.factions ?? [])
  const unread = lists.flatMap((list, index) => (!summaries[index] && earlier(list.catalogueId) ? [index] : []))
  for (const batch of chunks(unread, ARMY_SUMMARIES_MAX)) {
    const lookups = batch.map((index) => ({ key: lists[index]!.id, userId: lists[index]!.userId }))
    const stored = new Map((await app().repository.armySummaries(lookups)).map((row) => [row.key, row]))
    for (const index of batch) {
      const row = stored.get(lists[index]!.id)
      if (row && servesListing(lists[index]!, row, earlier))
        summaries[index] = { points: row.points, problem: row.problem, fielded: row.fielded }
    }
  }
  const missing = lists.flatMap((_, index) => (summaries[index] ? [] : [index]))
  if (!missing.length) return summaries as ArmySummary[]
  const found = await priceable(missing.map((index) => lists[index]!))
  const present = missing.flatMap((index, at) => (found[at] ? [{ index, priced: found[at] }] : []))
  const assessed = await cachedRosterAssessmentsFor(present.map(({ priced }) => priced))
  for (const index of missing) summaries[index] = ABSENT
  for (const [at, { index }] of present.entries()) summaries[index] = summaryOf(assessed[at]!)
  const rows = present.flatMap(({ index, priced }) => {
    const row = summaryRow(lists[index]!, { ...priced, updatedAt: Number(priced.updatedAt) }, summaries[index]!, earlier)
    return row ? [row] : []
  })
  // A read writing is a deliberate exception: the rows are derived on the server from stored lists, with nothing taken from
  // the request, rewriting one changes nothing, and the write checks in its own transaction that each list still holds.
  for (const batch of chunks(rows, ARMY_SUMMARIES_MAX))
    void app()
      .repository.storeArmySummaries(batch)
      .catch((error: unknown) => reportServerFailure({ event: 'army_summaries_store_failed', error }, 'warn'))
  return summaries as ArmySummary[]
}

/** The picks each army fielded, read from its battle's log. */
export async function playedPicks(armies: PlayedArmies) {
  const picks = []
  for (const batch of chunks(armies, PICKS_BATCH)) picks.push(...(await app().service.battleFeedService.playedArmyPicks(batch)))
  return picks
}

/** Each finished battle's army's summary, by position; only an army priced now has its battle's log read. */
export const playedSummariesFor = (armies: PlayedArmies) =>
  armySummariesFor(
    armies.map((army) => ({ ...playedListing(army), army })),
    async (missed) => {
      const picked = await playedPicks(missed.map(({ army }) => army))
      return missed.map(({ army }, index) => {
        const fielded = picked[index]
        return fielded ? playedPriceable(army, fielded) : null
      })
    },
  )
