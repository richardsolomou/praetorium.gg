import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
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
import { catalogueEditionId } from '../core/catalogueEdition'
import { chunks } from '../core/collections'
import { playedPriceable } from '../core/playedArmies'
import { app } from './app'
import { earlierArmies, PICKS_BATCH } from './earlierArmies'
import { pricingFingerprint } from './pricingFingerprint'
import { cachedRosterAssessmentsFor, heldRosterAssessments } from './rosterPrices'
import { reportServerFailure } from './serverTelemetry'

type Priceable = Parameters<typeof cachedRosterAssessmentsFor>[0][number]
type PlayedArmies = Parameters<ReturnType<typeof app>['service']['battleFeedService']['playedArmyPicks']>[0]
type FieldedPicks = NonNullable<Awaited<ReturnType<ReturnType<typeof app>['service']['battleFeedService']['playedArmyPicks']>>[number]>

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

/** Each list's summary by position, and the rows to store for those priced or held with none stored for their input. */
async function summarise(lists: readonly ArmyPricing[], { warm = false }: SummaryReading) {
  const summaries: (ArmySummary | undefined)[] = Array(lists.length)
  const settled = lists.flatMap(({ whole }, index) => (whole ? [index] : []))
  const fingerprints = lists.map(({ priceable }) => pricingFingerprint(priceable, app().pricesRevision(priceable.catalogueId)))
  const earlier = onEarlierRulesVersion((await app().factionIndexFor())?.factions ?? [])
  const unread = settled.filter((index) => earlier(lists[index]!.listing.catalogueId))
  for (const batch of chunks(unread, ARMY_SUMMARIES_MAX)) {
    const lookups = batch.map((index) => ({ key: lists[index]!.listing.id, userId: lists[index]!.listing.userId }))
    const stored = new Map((await app().repository.armySummaries(lookups)).map((row) => [row.key, row]))
    for (const index of batch) {
      const row = stored.get(lists[index]!.listing.id)
      if (row && servesListing(row, fingerprints[index]!, earlier))
        summaries[index] = { points: row.points, problem: row.problem, fielded: row.fielded }
    }
  }
  // Read after storage, so a list priced while its version was current is stored once that version is earlier.
  const open = settled.filter((index) => !summaries[index])
  const held = await heldRosterAssessments(open.map((index) => lists[index]!.priceable))
  const kept: number[] = []
  for (const [at, index] of open.entries()) {
    const assessment = held[at]
    if (!assessment) continue
    summaries[index] = summaryOf(assessment)
    kept.push(index)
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
  const rows = [...kept, ...priced].flatMap((index) => {
    const { listing, priceable } = lists[index]!
    const row = summaryRow(listing, { catalogueId: priceable.catalogueId, fingerprint: fingerprints[index]! }, summaries[index]!, earlier)
    return row ? [row] : []
  })
  return { summaries: Array.from(summaries, (summary) => summary ?? null), rows }
}

/**
 * Each list's summary, by position. A list on the current rules version or a preview is priced, since a points update or
 * the preview itself changes it in place; one on an earlier version reads the summary stored for the same pricing input,
 * so showing it never loads that version, and is priced and stored only when none is. Null only for a list a warm-up
 * leaves unpriced.
 */
export async function armySummariesFor(lists: readonly ArmyPricing[], reading: SummaryReading = {}): Promise<(ArmySummary | null)[]> {
  if (!lists.length) return []
  const { summaries, rows } = await summarise(lists, reading)
  // A read writing is a deliberate exception: the rows are derived on the server from stored lists, with nothing taken from
  // the request, rewriting one changes nothing, and the write checks in its own transaction that each list is still public.
  for (const batch of chunks(rows, ARMY_SUMMARIES_MAX))
    void app()
      .repository.storeArmySummaries(batch)
      .catch((error: unknown) => reportServerFailure({ event: 'army_summaries_store_failed', error }, 'warn'))
  return summaries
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

/** Lists one pass of the job prices and stores at once. */
const JOB_BATCH = 25

/**
 * Stores every missing summary of the lists `earlier` takes, one rules version at a time, so the job holds at most one
 * cold build in the queue and never evicts a version it still has lists for.
 */
async function storeEarlierSummaries(earlier: (catalogueId: string) => boolean) {
  const { rosterService, battleFeedService } = app().service
  const reads = { rosters: rosterService, battles: battleFeedService, factions: () => app().battleFactionsFor() }
  const byVersion = new Map<string, ArmyPricing[]>()
  for await (const { armies } of earlierArmies(reads, earlier))
    for (const army of armies) {
      const version = catalogueEditionId(pricingCatalogueId(army.priceable.catalogueId)) ?? ''
      const lists = byVersion.get(version) ?? []
      lists.push({ ...army, whole: true })
      byVersion.set(version, lists)
    }
  for (const lists of byVersion.values()) {
    // A reader's request queues its cold build ahead of the next version's.
    await yieldToEventLoop()
    for (const batch of chunks(lists, JOB_BATCH)) {
      const { rows } = await summarise(batch, {})
      for (const part of chunks(rows, ARMY_SUMMARIES_MAX)) await app().repository.storeArmySummaries(part)
    }
  }
}

/**
 * A job that stores the summary of every public list and finished public battle's army on an earlier rules version, so
 * the first readers after a new version becomes the default find them stored rather than load the one it replaced. Only
 * lists with no stored summary for their pricing input are priced. A run on the faction index revision and earlier
 * versions' prices revisions this job last finished on reads nothing, and a run while one is going does nothing; a run whose write fails finishes nothing, so the next one retries.
 */
export function earlierArmySummariesJob() {
  let running = false
  let finishedOn: string | undefined
  return async () => {
    if (running) return
    running = true
    try {
      const factionIndex = await app().factionIndexFor()
      if (!factionIndex?.revision) return
      const earlier = onEarlierRulesVersion(factionIndex.factions)
      const versions = factionIndex.factions.filter(({ id }) => earlier(id))
      const prices = [...new Set(versions.map(({ id }) => app().pricesRevision(id) ?? ''))].toSorted()
      const on = JSON.stringify([factionIndex.revision, prices])
      if (on === finishedOn) return
      if (versions.length) await storeEarlierSummaries(earlier)
      finishedOn = on
    } finally {
      running = false
    }
  }
}
