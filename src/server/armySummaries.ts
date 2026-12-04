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
import { pricingFingerprint } from './pricingFingerprint'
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
 * A list to summarise: where its summary is kept, what pricing reads of it now, or null when it is no longer there to
 * price, and whether that input is whole; a played army whose log moved past the digest it was listed from is not, so
 * it is priced without the cache and never stored.
 */
export type ArmyPricing = { listing: ArmyListing; priceable: Priceable | null; whole: boolean }

/**
 * Each list's summary, by position. A list on the current rules version or a preview is priced, since a points update or
 * the preview itself changes it in place; one on an earlier version reads the summary stored for the same pricing input,
 * so showing it never loads that version, and is priced and stored only when none is.
 */
export async function armySummariesFor(lists: readonly ArmyPricing[]): Promise<ArmySummary[]> {
  if (!lists.length) return []
  const summaries: (ArmySummary | undefined)[] = lists.map(({ priceable }) => (priceable ? undefined : ABSENT))
  const settled = lists.flatMap(({ priceable, whole }, index) => (priceable && whole ? [index] : []))
  const held = await heldRosterAssessments(settled.map((index) => lists[index]!.priceable!))
  for (const [at, index] of settled.entries()) if (held[at]) summaries[index] = summaryOf(held[at])
  const fingerprints = lists.map(({ priceable }) => priceable && pricingFingerprint(priceable))
  const earlier = onEarlierRulesVersion((await app().factionIndexFor())?.factions ?? [])
  const unread = settled.filter((index) => !summaries[index] && earlier(lists[index]!.listing.catalogueId))
  for (const batch of chunks(unread, ARMY_SUMMARIES_MAX)) {
    const lookups = batch.map((index) => ({ key: lists[index]!.listing.id, userId: lists[index]!.listing.userId }))
    const stored = new Map((await app().repository.armySummaries(lookups)).map((row) => [row.key, row]))
    for (const index of batch) {
      const row = stored.get(lists[index]!.listing.id)
      if (row && servesListing(row, fingerprints[index]!, earlier))
        summaries[index] = { points: row.points, problem: row.problem, fielded: row.fielded }
    }
  }
  const unpriced = (wanted: boolean) => lists.flatMap(({ whole }, index) => (!summaries[index] && whole === wanted ? [index] : []))
  const priced = unpriced(true)
  const partial = unpriced(false)
  const assessed = await cachedRosterAssessmentsFor(priced.map((index) => lists[index]!.priceable!))
  const uncached = await cachedRosterAssessmentsFor(
    partial.map((index) => lists[index]!.priceable!),
    { cache: false },
  )
  for (const [at, index] of partial.entries()) summaries[index] = summaryOf(uncached[at]!)
  for (const [at, index] of priced.entries()) summaries[index] = summaryOf(assessed[at]!)
  const rows = priced.flatMap((index) => {
    const { listing, priceable } = lists[index]!
    const row = summaryRow(listing, { catalogueId: priceable!.catalogueId, fingerprint: fingerprints[index]! }, summaries[index]!, earlier)
    return row ? [row] : []
  })
  // A read writing is a deliberate exception: the rows are derived on the server from stored lists, with nothing taken from
  // the request, rewriting one changes nothing, and the write checks in its own transaction that each list is still public.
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

/**
 * Each finished battle's army's summary, by position, priced from one read of its battle's log: its fingerprint needs its
 * picks, which only the log holds.
 */
export async function playedSummariesFor(armies: PlayedArmies) {
  const picked = await playedPicks(armies)
  return armySummariesFor(
    armies.map((army, index) => {
      const fielded = picked[index]
      return {
        listing: playedListing(army),
        priceable: fielded ? playedPriceable(army, fielded) : null,
        whole: fielded?.revision === army.revision,
      }
    }),
  )
}
