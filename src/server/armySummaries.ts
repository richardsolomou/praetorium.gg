import { setImmediate as yieldToEventLoop, setTimeout as pause } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import {
  ARMY_SUMMARIES_MAX,
  type ArmyListing,
  type ArmySummary,
  keepsSummary,
  onEarlierRulesVersion,
  playedListing,
  servesListing,
  type StoredArmySummary,
  type SummarisedVersion,
  summarisedVersions,
  summaryRow,
} from '../core/armySummaries'
import { catalogueEditionId } from '../core/catalogueEdition'
import { chunks, groupBy, RecentlyUsed } from '../core/collections'
import { playedPriceable } from '../core/playedArmies'
import { app } from './app'
import { currentFingerprint, playedFingerprint, pricingFingerprint } from './pricingFingerprint'
import { cachedRosterAssessmentsFor, heldRosterAssessments } from './rosterPrices'
import { reportServerFailure } from './serverTelemetry'
import { priceRevisionFor } from './storedRosterPrices'
import { PICKS_BATCH, pickedArmies, publicRostersOn, sampledPublicRosters, type SummarisedArmy } from './summarisedArmies'
import { trackWork } from './workInFlight'

type Priceable = Parameters<typeof cachedRosterAssessmentsFor>[0][number]
type PlayedArmies = Parameters<ReturnType<typeof app>['service']['battleFeedService']['playedArmyPicks']>[0]
type FieldedPicks = NonNullable<Awaited<ReturnType<ReturnType<typeof app>['service']['battleFeedService']['playedArmyPicks']>>[number]>

const summaryOf = ({ points, verdict, fielded }: Awaited<ReturnType<typeof cachedRosterAssessmentsFor>>[number]): ArmySummary => ({
  points,
  problem: verdict.problem,
  fielded,
})

/**
 * `whole` is false for a played army whose log moved past the digest it was listed from, so it is priced without the
 * cache and never stored.
 */
export type ArmyPricing = { listing: ArmyListing; priceable: Priceable; whole: boolean }

/**
 * A warm-up loads no rules version that is not the default, so a list on one with no stored summary is left for a
 * reader's request to price.
 */
export type SummaryReading = { warm?: boolean }

type VersionOf = (catalogueId: string) => SummarisedVersion

/**
 * A battle's army hashes its battle revision and prices (`playedFingerprint`), which needs no picks; null for a list
 * whose version names no prices revision.
 */
export const fingerprintOf = ({ listing, priceable }: { listing: ArmyListing; priceable: Priceable }, versions: VersionOf) => {
  if (listing.battleId !== null) return playedFingerprint(listing, priceRevisionFor(listing.catalogueId))
  if (versions(priceable.catalogueId) === 'current') return currentFingerprint(priceable, priceRevisionFor(priceable.catalogueId))
  return pricingFingerprint(priceable, app().pricesRevision(priceable.catalogueId))
}

/** Everything but the roster itself that `fingerprintOf` reads. */
export const fingerprintedUnder = (catalogueId: string, versions: VersionOf) =>
  [versions(catalogueId), priceRevisionFor(catalogueId), app().pricesRevision(catalogueId)].join('|')

export const versionsNow = async () => summarisedVersions((await app().factionIndexFor())?.factions ?? [])

/**
 * Discover's counts read nearly every public list each minute and would otherwise read all their rows each time; it
 * holds as many as the counts read, since a smaller one would drop each before its next read.
 */
const knownStored = new RecentlyUsed<string, ArmySummary>(20_000)
const storedKey = (listing: { id: string; userId: string }, fingerprint: string) => `${listing.id}:${listing.userId}:${fingerprint}`

async function storeRows(rows: readonly StoredArmySummary[], versions: VersionOf) {
  await app().repository.storeArmySummaries(rows)
  for (const { key: id, userId, battleId, fingerprint, catalogueId, points, problem, fielded } of rows)
    if (battleId === null && versions(catalogueId) === 'current')
      knownStored.set(storedKey({ id, userId }, fingerprint), { points, problem, fielded })
}

/** By position, undefined for a list with none for its fingerprint. */
export async function storedSummaries(lists: readonly { listing: ArmyListing; fingerprint: string | null }[], versions: VersionOf) {
  const summaries: (ArmySummary | undefined)[] = Array(lists.length)
  const kept = lists.flatMap(({ listing, fingerprint }, index) => {
    if (fingerprint === null || !keepsSummary(listing, versions)) return []
    summaries[index] = knownStored.get(storedKey(listing, fingerprint))
    return summaries[index] ? [] : [index]
  })
  for (const batch of chunks(kept, ARMY_SUMMARIES_MAX)) {
    const lookups = batch.map((index) => ({ key: lists[index]!.listing.id, userId: lists[index]!.listing.userId }))
    const stored = new Map((await app().repository.armySummaries(lookups)).map((row) => [row.key, row]))
    for (const index of batch) {
      const { listing, fingerprint } = lists[index]!
      const row = stored.get(listing.id)
      if (!row || !servesListing(row, fingerprint!, versions)) continue
      const summary = { points: row.points, problem: row.problem, fielded: row.fielded }
      summaries[index] = summary
      if (listing.battleId !== null || versions(row.catalogueId) !== 'current') continue
      // One known already was stored while this row was read, so it may correct it (`currentSummariesRecheck`).
      const key = storedKey(listing, fingerprint!)
      if (!knownStored.has(key)) knownStored.set(key, summary)
    }
  }
  return summaries
}

/** By position, with the rows to store for those that had none stored. */
async function summarise(lists: readonly ArmyPricing[], { warm = false }: SummaryReading) {
  const versions = await versionsNow()
  const fingerprints = lists.map((list) => fingerprintOf(list, versions))
  // A played army whose log moved past its digest is priced from input its fingerprint does not name.
  const summaries = await storedSummaries(
    lists.map(({ listing, whole }, index) => ({ listing, fingerprint: whole ? fingerprints[index]! : null })),
    versions,
  )
  const settled = lists.flatMap(({ whole }, index) => (whole ? [index] : []))
  // Read after storage, so a list held without a stored summary still gets one.
  const open = settled.filter((index) => !summaries[index])
  const held = await heldRosterAssessments(open.map((index) => lists[index]!.priceable))
  const kept: number[] = []
  for (const [at, index] of open.entries()) {
    const assessment = held[at]
    if (!assessment) continue
    summaries[index] = summaryOf(assessment)
    kept.push(index)
  }
  const waits = (index: number) => warm && app().loadsOnDemand(lists[index]!.priceable.catalogueId)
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
  // A catalogue refreshed while these were priced may have priced them from what their fingerprints no longer name.
  const after = lists.map((list) => fingerprintOf(list, versions))
  const rows = [...kept, ...priced].flatMap((index) => {
    const { listing, priceable } = lists[index]!
    const fingerprint = fingerprints[index] === after[index] ? fingerprints[index] : null
    const row = fingerprint && summaryRow(listing, { catalogueId: priceable.catalogueId, fingerprint }, summaries[index]!, versions)
    return row ? [row] : []
  })
  return { summaries: Array.from(summaries, (summary) => summary ?? null), rows, versions }
}

/** One write after another, since a read that priced every list, after a points update, would otherwise take the whole pool. */
let writing: Promise<unknown> = Promise.resolve()

function writeInTurn(rows: readonly StoredArmySummary[], versions: VersionOf) {
  const written = writing.then(() => storeRows(rows, versions))
  writing = written.catch(() => undefined)
  return written
}

/**
 * By position, priced only where no summary is stored, so a new server prices no list again; a preview's roster is
 * always priced, as a preview changes in place, and a battle's army is stored only by the job, so a slow read can never
 * replace the row the job stored since.
 */
export async function armySummariesFor(lists: readonly ArmyPricing[], reading: SummaryReading = {}): Promise<(ArmySummary | null)[]> {
  if (!lists.length) return []
  const { summaries, rows, versions } = await summarise(lists, reading)
  // A read writing is a deliberate exception: the rows derive from stored lists with nothing taken from the request,
  // and the write checks in its own transaction that each list is still public.
  const rosters = rows.filter(({ battleId }) => battleId === null)
  for (const batch of chunks(rosters, ARMY_SUMMARIES_MAX))
    void writeInTurn(batch, versions).catch((error: unknown) =>
      reportServerFailure({ event: 'army_summaries_store_failed', error }, 'warn'),
    )
  return summaries
}

/**
 * The server this one replaces runs at most 20 seconds plus Docker's ten-second grace period and may price as an older
 * release did, so what it stored last is there to correct once this has passed.
 */
const RECHECK_AFTER_MS = 2 * 60_000

/** Lets requests be served between pages. */
const RECHECK_PAUSE_MS = 100

/** Lists of each current book priced before a wrong one is found, so a change to any faction shows. */
const RECHECK_SAMPLE = 10

/** So a short database outage doesn't end the recheck. */
const RECHECK_RETRIES = 2
const RECHECK_RETRY_MS = 5 * 60_000

/**
 * A release that changes how a list prices without a new `ASSESSMENT_VERSION` keeps every key, so this prices a sample
 * once per process and every list once a sample differs, reporting how many as one warning; it leaves the rows alone
 * without `built`, since a failed build may price a list wrongly without an error.
 */
export function currentSummariesRecheck() {
  let done = false
  /** Kept once a sample finds a wrong summary, so a whole walk that fails is a whole one again. */
  let whole = false
  /** True when a sample found a wrong summary, which it leaves to a whole walk. */
  const run = async (current: () => boolean): Promise<boolean> => {
    const startedAt = performance.now()
    const sampled = !whole
    const versions = await versionsNow()
    let checked = 0
    let corrected = 0
    let failure: { error: unknown } | undefined
    try {
      const isCurrent = (catalogueId: string) => versions(catalogueId) === 'current'
      const books = ((await app().factionIndexFor())?.factions ?? []).flatMap(({ id }) => (isCurrent(id) ? [id] : []))
      const rosters = app().service.rosterService
      const pages = whole ? publicRostersOn(rosters, isCurrent) : sampledPublicRosters(rosters, books, RECHECK_SAMPLE)
      for await (const page of pages) {
        if (!current()) return false
        const { priced, rows, failed } = await recheckedSummaries(page, versions)
        failure ??= failed
        // A catalogue swapped in meanwhile may have priced some of these.
        if (!current()) return false
        checked += priced.length
        // A row found right may have been corrected by another server after this process read it.
        const known = priced.map(({ row, summary }) => ({ key: storedKey({ id: row.key, userId: row.userId }, row.fingerprint), summary }))
        const outdated = known.some(({ key, summary }) => knownStored.has(key) && !isDeepStrictEqual(knownStored.get(key), summary))
        if (sampled && (rows.length || outdated)) return (whole = true)
        for (const { key, summary } of known) knownStored.set(key, summary)
        if (rows.length) await writeInTurn(rows, versions)
        corrected += rows.length
        await pause(RECHECK_PAUSE_MS, undefined, { ref: false })
      }
      if (failure) throw failure.error
      done = true
      return false
    } finally {
      if (corrected) reportServerFailure({ event: 'army_summaries_corrected', summaries: corrected }, 'warn')
      console.info({
        event: 'army_summaries_rechecked',
        sampled,
        checked,
        corrected,
        finished: done,
        duration_ms: Math.round(performance.now() - startedAt),
      })
    }
  }
  return async (current: () => boolean, built: boolean) => {
    if (done || !built) return
    await pause(RECHECK_AFTER_MS, undefined, { ref: false })
    for (let left = RECHECK_RETRIES; ; left--) {
      try {
        return await trackWork('army_summaries_recheck', async () => {
          if (await run(current)) await run(current)
        })
      } catch (error) {
        if (!left) throw error
      }
      await pause(RECHECK_RETRY_MS, undefined, { ref: false })
    }
  }
}

/**
 * Uncached, so no price held or stored answers for the one being checked; lists that fail to price together are priced
 * one at a time, and `onFailure` takes the error of each that still fails.
 */
async function pricedNow<L extends { priceable: Priceable }>(
  lists: readonly L[],
  onFailure: (error: unknown) => void,
): Promise<(L & { summary: ArmySummary })[]> {
  try {
    const assessments = await cachedRosterAssessmentsFor(
      lists.map(({ priceable }) => priceable),
      { cache: false, background: true },
    )
    return lists.map((list, index) => ({ ...list, summary: summaryOf(assessments[index]!) }))
  } catch (error) {
    if (lists.length === 1) {
      onFailure(error)
      return []
    }
  }
  const alone = []
  for (const list of lists) alone.push(...(await pricedNow([list], onFailure)))
  return alone
}

/**
 * A list with no total could not be priced at all, which says nothing of the one stored, so it is left out; `failed`
 * holds the first error, and the others are still checked.
 */
async function recheckedSummaries(lists: readonly SummarisedArmy[], versions: VersionOf) {
  const lookups = lists.map(({ listing }) => ({ key: listing.id, userId: listing.userId }))
  // From storage, since what this process knows is stored is what it read there.
  const stored = new Map((await app().repository.armySummaries(lookups)).map((row) => [row.key, row]))
  const answered = lists.flatMap(({ listing, priceable }) => {
    const row = stored.get(listing.id)
    const fingerprint = fingerprintOf({ listing, priceable }, versions)
    return row && fingerprint !== null && servesListing(row, fingerprint, versions) ? [{ row, priceable }] : []
  })
  const rows: StoredArmySummary[] = []
  const priced: { row: StoredArmySummary; summary: ArmySummary }[] = []
  let failed: { error: unknown } | undefined
  for (const { row, summary } of await pricedNow(answered, (error) => (failed ??= { error }))) {
    if (summary.points === null) continue
    priced.push({ row, summary })
    const now = { ...row, ...summary }
    if (!isDeepStrictEqual(now, { ...row })) rows.push(now)
  }
  return { priced, rows, failed }
}

/**
 * By position, null for an army whose battle the public feed no longer shows `viewerId` as played, which a caller
 * drops.
 */
export async function playedPicks(armies: PlayedArmies, viewerId: string | null) {
  const picks = []
  for (const batch of chunks(armies, PICKS_BATCH)) picks.push(...(await app().service.battleFeedService.playedArmyPicks(batch, viewerId)))
  return picks
}

/** By position, priced from one read of each battle's log where no summary is stored. */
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

/**
 * By position, read from its digest without its battle's log; undefined for one with none, which the job prices once it
 * reaches it.
 */
export async function storedPlayedSummaries(armies: PlayedArmies) {
  const listings = armies.map((army) => playedListing(army))
  return storedSummaries(
    listings.map((listing) => ({ listing, fingerprint: playedFingerprint(listing, priceRevisionFor(listing.catalogueId)) })),
    await versionsNow(),
  )
}

/**
 * Walks every army this often even when nothing it keys on moved, so a row a stale write replaced, or one a digest
 * rebuilt without a battle change left out, is stored again.
 */
const PLAYED_WALK_MS = 60 * 60_000

const JOB_BATCH = 25

const versionOf = (catalogueId: string) => catalogueEditionId(catalogueId) ?? ''

async function storeSummaries(lists: readonly ArmyPricing[]) {
  for (const batch of chunks(lists, JOB_BATCH)) {
    const { rows, versions } = await summarise(batch, {})
    for (const part of chunks(rows, ARMY_SUMMARIES_MAX)) await storeRows(part, versions)
  }
}

/**
 * Tries a batch that fails one army at a time and leaves one that still fails for the next walk, so it never holds up
 * the others or the battles that change after it.
 */
async function storePlayedSummaryLists(lists: readonly ArmyPricing[]) {
  for (const batch of chunks(lists, JOB_BATCH)) {
    try {
      await storeSummaries(batch)
    } catch {
      let failed = 0
      let error: unknown
      for (const list of batch)
        await storeSummaries([list]).catch((cause: unknown) => {
          failed += 1
          error = cause
        })
      if (failed) reportServerFailure({ event: 'army_summaries_played_failed', error, armies: failed })
    }
  }
}

/**
 * One rules version at a time, so the job holds at most one cold build in the queue and never evicts a version it still
 * has lists for.
 */
async function storeByVersion(lists: readonly ArmyPricing[], store = storeSummaries) {
  for (const versionLists of groupBy(lists, ({ priceable }) => versionOf(priceable.catalogueId)).values()) {
    // A reader's request queues its cold build ahead of the next version's.
    await yieldToEventLoop()
    await store(versionLists)
  }
}

async function storeEarlierRosterSummaries(earlier: (catalogueId: string) => boolean) {
  const lists: ArmyPricing[] = []
  for await (const rosters of publicRostersOn(app().service.rosterService, earlier))
    lists.push(...rosters.map((list) => ({ ...list, whole: true })))
  await storeByVersion(lists)
}

/** An army whose version names no prices revision is never stored, so it is left for readers to price. */
async function unstored(armies: PlayedArmies) {
  const stored = await storedPlayedSummaries(armies)
  return armies.flatMap((army, index) => (!stored[index] && priceRevisionFor(army.copied.catalogueId) !== null ? [index] : []))
}

/**
 * Only digests are held across the walk; logs are read a batch at a time, one rules version after another, as they are
 * priced.
 */
async function storePlayedSummaries() {
  const battles = app().service.battleFeedService
  const open: PlayedArmies[number][] = []
  for await (const { armies } of battles.playedArmyPages(await app().battleFactionsFor(), false)) {
    const read = armies.map(({ army }) => army)
    open.push(...(await unstored(read)).map((index) => read[index]!))
  }
  for (const versionArmies of groupBy(open, (army) => versionOf(army.copied.catalogueId)).values()) {
    await yieldToEventLoop()
    for (const batch of chunks(versionArmies, PICKS_BATCH)) {
      const { armies } = await pickedArmies(battles, batch)
      await storePlayedSummaryLists(armies.map((army) => ({ ...army, whole: true })))
    }
  }
}

/** Read straight from their logs. */
async function storeChangedPlayedSummaries(battleIds: readonly string[]) {
  for (const ids of chunks(battleIds, PICKS_BATCH)) {
    const read = await app().service.battleFeedService.playedArmiesIn(ids)
    const open = await unstored(read.map(({ army }) => army))
    await storeByVersion(
      open.map((index) => {
        const { army, fielded } = read[index]!
        return { listing: playedListing(army), priceable: playedPriceable(army, fielded), whole: true }
      }),
      storePlayedSummaryLists,
    )
  }
}

/**
 * Keeps stored summaries caught up for public lists on earlier rules versions and every finished public battle's army,
 * so readers never load a version; lists are walked again only when the faction index or an earlier version's prices
 * moved, armies then or after `PLAYED_WALK_MS`, and neither pass's failure holds up the other.
 */
export function armySummariesJob() {
  let running = false
  let rostersOn: string | undefined
  let playedOn: string | undefined
  let walkedAt = 0
  let changedAfter: number | undefined
  return async () => {
    if (running) return
    running = true
    try {
      const factionIndex = await app().factionIndexFor()
      if (!factionIndex?.revision) return
      const earlier = onEarlierRulesVersion(factionIndex.factions)
      const versions = factionIndex.factions.filter(({ id }) => earlier(id))
      const prices = [...new Set(versions.map(({ id }) => app().pricesRevision(id) ?? ''))].toSorted()
      const rosters = JSON.stringify([factionIndex.revision, prices])
      if (rosters !== rostersOn) {
        try {
          if (versions.length) await storeEarlierRosterSummaries(earlier)
          rostersOn = rosters
        } catch (error) {
          reportServerFailure({ event: 'army_summaries_job_failed', error })
        }
      }
      // Read before the first walk, so a battle that changes during it is read again, from its log, on the next run.
      changedAfter ??= await app().repository.battleChangesRevision()
      // The changed battles go first, so a walk that keeps failing on one army never holds up newly finished ones.
      const { cursor, battleIds } = await app().repository.battleChanges(changedAfter)
      if (battleIds.length) await storeChangedPlayedSummaries(battleIds)
      changedAfter = cursor
      const played = JSON.stringify([factionIndex.revision, app().everyPricesRevision()])
      const now = Date.now()
      if (played !== playedOn || now - walkedAt >= PLAYED_WALK_MS) {
        await storePlayedSummaries()
        playedOn = played
        walkedAt = now
      }
    } finally {
      running = false
    }
  }
}
