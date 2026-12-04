import { setTimeout as pause } from 'node:timers/promises'
import { pricingCatalogueId } from '../core/armySummaries'
import { chunks } from '../core/collections'
import { type PriceRevisions, ROSTER_PRICES_MAX, type StoredRosterPrice } from '../core/storedRosterPrices'
import { app } from './app'
import { ASSESSMENT_VERSION, pricingFingerprint } from './pricingFingerprint'
import { rosterFromRow } from './rosterPersistence'
import { cachedRosterAssessmentsFor } from './rosterPrices'
import type { RosterVerdict } from './rosterStatus'
import { reportServerFailure } from './serverTelemetry'

/** A saved roster to price, with whose it is. */
export type OwnedPriceable = Parameters<typeof cachedRosterAssessmentsFor>[0][number] & { userId: string }
type Assessment = Awaited<ReturnType<typeof cachedRosterAssessmentsFor>>[number]
export type RosterPrice = { points: number | null; problem: RosterVerdict['problem'] }

const versionOf = (roster: { updatedAt: Date | number }) => new Date(roster.updatedAt).getTime()
/** What a stored price was priced from, which keeping a list's translations changes at the same version. */
const inputOf = (roster: OwnedPriceable) => pricingFingerprint(roster, null)

/**
 * What a stored price answers under for a list on `catalogueId`: how an assessment is computed (`ASSESSMENT_VERSION`)
 * and the prices revision of the rules version it prices on, after any fold. A deploy or catalogue swap that leaves those
 * prices alone leaves the price answering. Null for a version the snapshot names no prices revision for, whose lists are
 * priced but never stored.
 */
export function priceRevisionFor(catalogueId: string) {
  const prices = app().pricesRevision(pricingCatalogueId(catalogueId))
  return prices ? `${ASSESSMENT_VERSION}:${prices}` : null
}

/**
 * The current price revision of every catalogue a list can price on, by that catalogue's ID: each the loaded snapshot
 * holds, since a list on a book a rules version overrides keeps its plain ID, and each the faction index names.
 */
export async function currentPriceRevisions(): Promise<PriceRevisions> {
  const factions = (await app().factionIndexFor())?.factions ?? []
  const ids = new Set([...(app().catalogue()?.index.catalogues.keys() ?? []), ...factions.map(({ id }) => id)].map(pricingCatalogueId))
  return Object.fromEntries(
    [...ids].flatMap((id) => {
      const revision = priceRevisionFor(id)
      return revision ? [[id, revision] as const] : []
    }),
  )
}

/** Each roster's stored price that answers for it, by position: one priced from its input at its version under its revision now. */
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
      row.catalogueId === pricingCatalogueId(roster.catalogueId) &&
      row.revision === priceRevisionFor(roster.catalogueId)
    return answers ? row : undefined
  })
}

type Priced = { roster: OwnedPriceable; revision: string; price: RosterPrice }

/**
 * Stores what these rosters priced as, each under the revision read before it was priced. A roster whose revision has
 * moved on since is left out, since its price may be the old prices', and the answer says whether any was.
 */
async function writePrices(priced: readonly Priced[]) {
  const current = priced.filter(({ roster, revision }) => priceRevisionFor(roster.catalogueId) === revision)
  const rows = current.map(({ roster, revision, price }) => ({
    rosterId: roster.id,
    userId: roster.userId,
    updatedAt: versionOf(roster),
    catalogueId: pricingCatalogueId(roster.catalogueId),
    input: inputOf(roster),
    revision,
    points: price.points,
    problem: price.problem,
  }))
  for (const batch of chunks(rows, ROSTER_PRICES_MAX)) await app().repository.storeRosterPrices(batch)
  return current.length === priced.length
}

/**
 * Each roster's points and legality problem, by position: its stored price where one answers for it, else its assessment,
 * held by this server or priced now, which is then stored in the background. `assess` names a roster to assess whatever
 * is stored, for a reader that needs more than the price, such as each unit's loadout or what a data update changed;
 * every assessment comes back beside its price.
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
  // A read writing is a deliberate exception, as with army summaries: each row is derived on the server from the stored
  // list it names, and the write keeps it only while that list is still its owner's at the version priced.
  if (unstored.length)
    void writePrices(unstored).catch((error: unknown) => reportServerFailure({ event: 'roster_prices_store_failed', error }, 'warn'))
  return results
}

/** Rosters one repricing batch reads and prices, and how long it pauses after each so requests are served in between. */
const REFILL_BATCH = 100
const REFILL_PAUSE_MS = 100

/**
 * Prices and stores every saved roster with no stored price at its version, or one whose rules version's prices have
 * moved since: public ones first, which Discover's points range reads, each checked against its stored price's input
 * too, then the rest, a batch at a time. A start or
 * swap that leaves every version's prices alone prices nothing. Only rosters on a rules version the server already
 * holds are priced: one on a version that loads on demand, as the warm-ups leave it (`armySummariesFor`), waits for
 * whatever displays it, since loading a version takes seconds. It stops once a revision moves under it, since the run
 * that change starts begins again, and logs what it priced, what it skipped and how long it took.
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
      // Public lists are read whole, since a price written from other picks at the same version, as an older release
      // keeping a list's translations leaves it, answers in SQL and keeps the list off Discover; only their input says so.
      const page = await app().repository.unpricedRosters({ revisions, publicOnly, everyRoster: publicOnly, after, limit: REFILL_BATCH })
      const read = page.rows.flatMap((row) => {
        const roster = { ...rosterFromRow(row), userId: row.userId }
        const revision = priceRevisionFor(roster.catalogueId)
        return revision ? [{ roster, revision, unloaded: app().loadsOnDemand(pricingCatalogueId(roster.catalogueId)) }] : []
      })
      const answering = publicOnly
        ? await storedPrices(
            read.map(({ roster }) => roster),
            null,
          )
        : []
      const stale = read.filter((_list, index) => !answering[index])
      const unloaded = stale.filter((list) => list.unloaded)
      skipped += unloaded.length
      // Its price is dropped rather than repriced, which would load its version; Discover then keeps it for a reader to price.
      if (publicOnly && unloaded.length) await app().repository.forgetRosterPrices(unloaded.map(({ roster }) => roster.id))
      const rosters = stale.filter((list) => !list.unloaded)
      // Uncached, so a walk over every roster does not push out the lists readers are looking at.
      const assessments = await cachedRosterAssessmentsFor(
        rosters.map(({ roster }) => roster),
        { cache: false },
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
