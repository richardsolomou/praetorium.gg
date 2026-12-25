import { setTimeout as pause } from 'node:timers/promises'
import { chunks } from '../core/collections'
import { bookIdsOf } from '../shared/catalogueIndex'
import { type PriceRevisions, ROSTER_PRICES_MAX, type StoredRosterPrice } from '../core/storedRosterPrices'
import { app } from './app'
import { priceRevision, pricingFingerprint } from './pricingFingerprint'
import { rosterFromRow } from './rosterPersistence'
import { cachedRosterAssessmentsFor } from './rosterPrices'
import type { RosterVerdict } from './rosterStatus'
import { reportServerFailure } from './serverTelemetry'

export type OwnedPriceable = Parameters<typeof cachedRosterAssessmentsFor>[0][number] & { userId: string }
type Assessment = Awaited<ReturnType<typeof cachedRosterAssessmentsFor>>[number]
export type RosterPrice = { points: number | null; problem: RosterVerdict['problem'] }

const versionOf = (roster: { updatedAt: Date | number }) => new Date(roster.updatedAt).getTime()
/** Keeping a list's translations changes its input at the same version. */
const inputOf = (roster: OwnedPriceable) => pricingFingerprint(roster, null)

/**
 * Includes every rules version's prices revision, since a pick kept in the earlier version it was saved in is priced
 * there; null for a version the snapshot names no prices revision for, whose lists are priced but never stored.
 */
export function priceRevisionFor(catalogueId: string) {
  const prices = app().pricesRevision(catalogueId)
  return priceRevision(prices, prices && app().everyPricesRevision())
}

/** Keyed by catalogue ID, plain ones too, since a list on a book a rules version overrides keeps its plain ID. */
export async function currentPriceRevisions(): Promise<PriceRevisions> {
  const factions = (await app().factionIndexFor())?.factions ?? []
  const loaded = app().catalogue()
  const ids = new Set([...(loaded ? bookIdsOf(loaded) : []), ...factions.map(({ id }) => id)])
  return Object.fromEntries(
    [...ids].flatMap((id) => {
      const revision = priceRevisionFor(id)
      return revision ? [[id, revision] as const] : []
    }),
  )
}

/** By position, answering only for the roster's input at its version under its revision now. */
async function storedPrices(rosters: readonly OwnedPriceable[], viewerId: string | null) {
  const held = new Map<string, StoredRosterPrice>()
  try {
    for (const batch of chunks(rosters, ROSTER_PRICES_MAX)) {
      const rows = await app().repository.rosterPrices({ ids: batch.map((roster) => roster.id), viewerId })
      for (const row of rows) held.set(row.rosterId, row)
    }
  } catch (error) {
    // Pricing answers without them, only slower.
    reportServerFailure({ event: 'roster_prices_read_failed', error }, 'warn')
  }
  return rosters.map((roster) => {
    const row = held.get(roster.id)
    const answers =
      row?.userId === roster.userId &&
      row.updatedAt === versionOf(roster) &&
      row.input === inputOf(roster) &&
      row.catalogueId === roster.catalogueId &&
      row.revision === priceRevisionFor(roster.catalogueId)
    return answers ? row : undefined
  })
}

type Priced = { roster: OwnedPriceable; revision: string; price: RosterPrice }

/**
 * A roster whose revision has moved on since it was priced is left out, since its price may be the old prices', and the
 * answer says whether any was.
 */
async function writePrices(priced: readonly Priced[]) {
  const current = priced.filter(({ roster, revision }) => priceRevisionFor(roster.catalogueId) === revision)
  const rows = current.map(({ roster, revision, price }) => ({
    rosterId: roster.id,
    userId: roster.userId,
    updatedAt: versionOf(roster),
    catalogueId: roster.catalogueId,
    input: inputOf(roster),
    revision,
    points: price.points,
    problem: price.problem,
  }))
  for (const batch of chunks(rows, ROSTER_PRICES_MAX)) await app().repository.storeRosterPrices(batch)
  return current.length === priced.length
}

/**
 * By position, stored in the background when priced now; `assess` names a roster to assess whatever is stored, for a
 * reader that needs each unit's loadout or what a data update changed.
 */
export async function rosterPricesFor<R extends OwnedPriceable>(
  rosters: readonly R[],
  viewerId: string | null,
  assess: (roster: R, stored: RosterPrice | undefined) => boolean = (_roster, stored) => !stored,
): Promise<(RosterPrice & { assessment?: Assessment })[]> {
  if (!rosters.length) return []
  const stored = await storedPrices(rosters, viewerId)
  const wanted = rosters.flatMap((roster, index) => (!stored[index] || assess(roster, stored[index]) ? [index] : []))
  const revisions = wanted.map((index) => priceRevisionFor(rosters[index]!.catalogueId))
  const assessments = await cachedRosterAssessmentsFor(wanted.map((index) => rosters[index]!))
  const assessed = new Map(wanted.map((index, at) => [index, assessments[at]!]))
  const results = rosters.map((_roster, index) => {
    const assessment = assessed.get(index)
    if (assessment) return { points: assessment.points, problem: assessment.verdict.problem, assessment }
    return { points: stored[index]!.points, problem: stored[index]!.problem }
  })
  const unstored = wanted.flatMap((index, at) => {
    const revision = revisions[at]
    return stored[index] || !revision ? [] : [{ roster: rosters[index]!, revision, price: results[index]! }]
  })
  // A read writing is a deliberate exception, as with army summaries: each row derives from the stored list it names,
  // and is kept only while that list is still its owner's at the version priced.
  if (unstored.length)
    void writePrices(unstored).catch((error: unknown) => reportServerFailure({ event: 'roster_prices_store_failed', error }, 'warn'))
  return results
}

/** Pauses after each batch so requests are served in between. */
const REFILL_BATCH = 100
const REFILL_PAUSE_MS = 100

/**
 * Public rosters go first, which Discover's points range reads; one on a version that loads on demand waits for
 * whatever displays it, since loading a version takes seconds, and the run stops once a revision moves under it, since
 * that change starts another.
 */
export async function refillRosterPrices() {
  const startedAt = performance.now()
  const orphans = await app().repository.deleteOrphanRosterPrices()
  const revisions = await currentPriceRevisions()
  let repriced = 0
  let skipped = 0
  let finished = true
  walk: for (const publicOnly of [true, false]) {
    let after: string | null = ''
    while (after !== null) {
      const page = await app().repository.unpricedRosters({ revisions, publicOnly, after, limit: REFILL_BATCH })
      const rosters = page.rows.flatMap((row) => {
        const roster = { ...rosterFromRow(row), userId: row.userId }
        const revision = priceRevisionFor(roster.catalogueId)
        if (!revision) return []
        if (app().loadsOnDemand(roster.catalogueId)) {
          skipped++
          return []
        }
        return [{ roster, revision }]
      })
      // Uncached, so a walk over every roster does not push out the lists readers are looking at.
      const assessments = await cachedRosterAssessmentsFor(
        rosters.map(({ roster }) => roster),
        { cache: false, background: true },
      )
      const priced = rosters.map(({ roster, revision }, index) => ({
        roster,
        revision,
        price: { points: assessments[index]!.points, problem: assessments[index]!.verdict.problem },
      }))
      repriced += priced.length
      if (!(await writePrices(priced))) {
        finished = false
        break walk
      }
      after = page.next
      await pause(REFILL_PAUSE_MS, undefined, { ref: false })
    }
  }
  console.info({
    event: 'roster_prices_refilled',
    repriced,
    skipped_unloaded: skipped,
    orphans_deleted: orphans,
    finished,
    duration_ms: Math.round(performance.now() - startedAt),
  })
}
