import {
  ARMY_SUMMARIES_MAX,
  type ArmyListing,
  type ArmySummary,
  onEarlierRulesVersion,
  playedListing,
  pricingCatalogueId,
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
type FieldedPicks = NonNullable<Awaited<ReturnType<ReturnType<typeof app>['service']['battleFeedService']['playedArmyPicks']>>[number]>

/** Armies whose battle logs one read fetches, well under the product database's cap on battles per read. */
const PICKS_BATCH = 100

const summaryOf = ({ points, verdict, fielded }: Awaited<ReturnType<typeof cachedRosterAssessmentsFor>>[number]): ArmySummary => ({
  points,
  problem: verdict.problem,
  fielded,
})

/**
 * A list to summarise: where its summary is kept, what pricing reads of it now, and whether that input is whole; a played
 * army whose log moved past the digest it was listed from is not, so it is priced without the cache and never stored.
 */
export type ArmyPricing = { listing: ArmyListing; priceable: Priceable; whole: boolean }

/**
 * What a read of summaries may do: a warm-up loads no rules version that is not the default, so a list on one with no
 * stored summary is left for a reader's request to price.
 */
export type SummaryReading = { warm?: boolean }

/**
 * Each list's summary, by position. A list on the current rules version or a preview is priced, since a points update or
 * the preview itself changes it in place; one on an earlier version reads the summary stored for the same pricing input,
 * so showing it never loads that version, and is priced and stored only when none is. Null only for a list a warm-up
 * leaves unpriced.
 */
export async function armySummariesFor(
  lists: readonly ArmyPricing[],
  { warm = false }: SummaryReading = {},
): Promise<(ArmySummary | null)[]> {
  if (!lists.length) return []
  const summaries: (ArmySummary | undefined)[] = Array(lists.length)
  const settled = lists.flatMap(({ whole }, index) => (whole ? [index] : []))
  const held = await heldRosterAssessments(settled.map((index) => lists[index]!.priceable))
  for (const [at, index] of settled.entries()) if (held[at]) summaries[index] = summaryOf(held[at])
  const fingerprints = lists.map(({ priceable }) => pricingFingerprint(priceable, app().pricesRevision(priceable.catalogueId)))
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
  const waits = (index: number) => warm && app().loadsOnDemand(pricingCatalogueId(lists[index]!.priceable.catalogueId))
  const unpriced = (wanted: boolean) =>
    lists.flatMap(({ whole }, index) => (!summaries[index] && whole === wanted && !waits(index) ? [index] : []))
  const priced = unpriced(true)
  const partial = unpriced(false)
  const assessed = await cachedRosterAssessmentsFor(priced.map((index) => lists[index]!.priceable))
  const uncached = await cachedRosterAssessmentsFor(
    partial.map((index) => lists[index]!.priceable),
    { cache: false },
  )
  for (const [at, index] of partial.entries()) summaries[index] = summaryOf(uncached[at]!)
  for (const [at, index] of priced.entries()) summaries[index] = summaryOf(assessed[at]!)
  const rows = priced.flatMap((index) => {
    const { listing, priceable } = lists[index]!
    const row = summaryRow(listing, { catalogueId: priceable.catalogueId, fingerprint: fingerprints[index]! }, summaries[index]!, earlier)
    return row ? [row] : []
  })
  // A read writing is a deliberate exception: the rows are derived on the server from stored lists, with nothing taken from
  // the request, rewriting one changes nothing, and the write checks in its own transaction that each list is still public.
  for (const batch of chunks(rows, ARMY_SUMMARIES_MAX))
    void app()
      .repository.storeArmySummaries(batch)
      .catch((error: unknown) => reportServerFailure({ event: 'army_summaries_store_failed', error }, 'warn'))
  return Array.from(summaries, (summary) => summary ?? null)
}

/**
 * Each army as its battle's log builds it now, by position, or null for one whose battle the public feed no longer shows
 * `viewerId` as played, which a caller drops.
 */
export async function playedPicks(armies: PlayedArmies, viewerId: string | null) {
  const picks = []
  for (const batch of chunks(armies, PICKS_BATCH)) picks.push(...(await app().service.battleFeedService.playedArmyPicks(batch, viewerId)))
  return picks
}

/**
 * Each army's summary, by position, priced from what one read of its battle's log built (`playedPicks`), since its
 * fingerprint needs its picks, which only the log holds.
 */
export async function pickedSummariesFor(armies: PlayedArmies, picked: readonly FieldedPicks[], reading?: SummaryReading) {
  return armySummariesFor(
    armies.map((army, index) => ({
      listing: playedListing(army),
      priceable: playedPriceable(army, picked[index]!),
      whole: picked[index]!.revision === army.revision,
    })),
    reading,
  )
}

/** Each finished battle's army's summary, by position, or null for an army `playedPicks` drops or a warm-up leaves unpriced. */
export async function playedSummariesFor(armies: PlayedArmies, viewerId: string | null, reading?: SummaryReading) {
  const picked = await playedPicks(armies, viewerId)
  const kept = armies.flatMap((army, index) => (picked[index] ? [{ army, fielded: picked[index] }] : []))
  const summaries = await pickedSummariesFor(
    kept.map(({ army }) => army),
    kept.map(({ fielded }) => fielded),
    reading,
  )
  const byArmy = new Map(kept.map(({ army }, at) => [army, summaries[at]!]))
  return armies.map((army) => byArmy.get(army) ?? null)
}
