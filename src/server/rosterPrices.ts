import { setImmediate as yieldToEventLoop, setTimeout as rest } from 'node:timers/promises'
import { catalogueEditionId } from '../core/catalogueEdition'
import { RecentlyUsed, remember } from '../core/collections'
import type { RosterPick } from '../core/roster'
import { withHeldVs } from '../core/savedPicks'
import { app } from './app'
import { calculateRosterAssessment, calculateRosterPrice, calculateRosterTotals } from '../shared/pricing'
import { savedRosterPriceInput } from '../shared/rosterPriceInput'
import { type RosterVerdict, rosterAssessment } from './rosterStatus'
import { pricingFingerprint } from './pricingFingerprint'
import { loadSavedVersions } from './savedVersions'
import type { FieldedUnit } from '../core/fieldedUnits'

/**
 * `updatedAt` moves with every save and the revision with every snapshot, so a stale entry can never be served, only
 * evicted.
 */
const rosterTotalsCache = new RecentlyUsed<string, ReturnType<typeof calculateRosterTotals>>(10_000)

const revisionKey = (roster: { id: string; updatedAt: Date | number }, revision: string) =>
  `${roster.id}:${new Date(roster.updatedAt).getTime()}:${revision}`

/**
 * Holds everything pricing reads: the list and the prices revision of its own version and of each version a pick prices
 * in; a version with no prices revision falls back to the snapshot's, which moves with all of them.
 */
const inputKey = (roster: PricedRoster, revision: string) => {
  const own = app().pricesRevision(roster.catalogueId)
  const every = own && app().everyPricesRevision()
  return `${roster.id}:${pricingFingerprint(roster, every ? `${own}:${every}` : revision)}`
}

const catalogueRevision = async () => (await app().factionIndexFor())?.revision ?? 'none'

function cachedByPosition<T>(rosters: readonly { catalogueId: string }[], keys: readonly string[], cache: RecentlyUsed<string, T> | null) {
  const values: T[] = Array(rosters.length)
  const missing = new Map<string, number[]>()
  rosters.forEach((roster, index) => {
    const key = keys[index]!
    if (cache?.has(key)) values[index] = cache.get(key)!
    else remember(missing, roster.catalogueId, () => []).push(index)
  })
  return { values, missing }
}

type TotalsRoster = {
  id: string
  name?: string
  updatedAt: Date | number
  catalogueId: string
  detachmentIds: string[]
  disposition: string | null
  limit: number
  picks: Parameters<typeof calculateRosterTotals>[0]['units']
  waivedRules: Parameters<typeof calculateRosterTotals>[0]['waivedRules']
}

export async function cachedRosterTotalsFor(rosters: readonly TotalsRoster[]) {
  if (!rosters.length) return []
  const revision = await catalogueRevision()
  const keys = rosters.map((roster) => revisionKey(roster, revision))
  const { values, missing } = cachedByPosition(rosters, keys, rosterTotalsCache)
  for (const [catalogueId, positions] of missing) {
    const loaded = await app().catalogueFor(catalogueId)
    const rules = await app().rulesFor(catalogueId)
    for (const index of positions) {
      const roster = rosters[index]!
      const input = {
        catalogueId: roster.catalogueId,
        detachmentIds: roster.detachmentIds,
        disposition: roster.disposition,
        limit: roster.limit,
        units: roster.picks,
        waivedRules: roster.waivedRules,
      }
      await loadSavedVersions(loaded, input)
      const totals = calculateRosterTotals(input, loaded, rules, roster.name)
      values[index] = totals
      rosterTotalsCache.set(keys[index]!, totals)
    }
  }
  return values
}

const rosterPriceCache = new RecentlyUsed<string, ReturnType<typeof calculateRosterPrice>>(500)

type PricedRoster = {
  id: string
  updatedAt: Date | number
  catalogueId: string
  detachmentIds: string[]
  disposition: string | null
  limit: number
  pointsBudget?: number | null
  picks: Parameters<typeof calculateRosterPrice>[0]['units']
  waivedRules: Parameters<typeof calculateRosterPrice>[0]['waivedRules']
  optionalRules: Parameters<typeof calculateRosterPrice>[0]['optionalRules']
  borrowedDetachmentId: string | null
}

export const cachedRosterPrice = (roster: PricedRoster, includeUnitLimits = false) =>
  pricedOnce(roster, includeUnitLimits ? ':unit-limits' : '', { ...savedRosterPriceInput(roster), includeUnitLimits })

/** Each served translation stands in for the `vs` its pick lacks, and such a price has a key of its own. */
export function cachedServedRosterPrice(roster: PricedRoster & { picks: readonly RosterPick[] }) {
  const picks: readonly RosterPick[] = roster.picks
  if (!picks.some((pick) => pick.translatedVs)) return cachedRosterPrice(roster)
  return pricedOnce(roster, ':held', savedRosterPriceInput({ ...roster, picks: picks.map(withHeldVs) }))
}

async function pricedOnce(roster: PricedRoster, variant: string, input: Parameters<typeof calculateRosterPrice>[0]) {
  const revision = await catalogueRevision()
  const key = `${inputKey(roster, revision)}${variant}`
  const cached = rosterPriceCache.get(key)
  if (cached !== undefined) return cached
  const [catalogue, rules] = await Promise.all([app().catalogueFor(roster.catalogueId), app().rulesFor(roster.catalogueId)])
  await loadSavedVersions(catalogue, input)
  const held = rosterPriceCache.get(key)
  if (held !== undefined) return held
  const price = calculateRosterPrice(input, catalogue, rules)
  // Kept only when the catalogue it was priced from is still the one its key names, as a live refresh may land meanwhile.
  if ((await catalogueRevision()) === revision) rosterPriceCache.set(key, price)
  return price
}

/** Library assessments keep points, verdicts and what Discover's loadout filters read, without retaining unit projections. */
type RosterAssessment = { verdict: RosterVerdict; points: number | null; fielded: FieldedUnit[] }
const rosterVerdictCache = new RecentlyUsed<string, RosterAssessment>(10_000)

/**
 * Rests after each 8 ms of work, because a request takes a dozen or more event-loop turns and work that gave way for
 * only one at a time held it nearly as long as it ran.
 */
const BACKGROUND_REST_MS = 16

/**
 * `cache: false` neither reads nor keeps a price, for an input that may not be whole; `background` rests between
 * slices, for a job no reader waits for.
 */
export async function cachedRosterAssessmentsFor(rosters: readonly PricedRoster[], { cache = true, background = false } = {}) {
  if (!rosters.length) return []
  const revision = await catalogueRevision()
  const keys = rosters.map((roster) => inputKey(roster, revision))
  const { values, missing } = cachedByPosition(rosters, keys, cache ? rosterVerdictCache : null)
  // Priced one catalogue at a time under one deadline checked before each list, since a first list on a fresh version
  // takes tens of milliseconds; loaded versions go first and each other version's catalogues together, so a read
  // spanning more versions than the loader holds never evicts one it has yet to price.
  const cold = new Map<string, string[]>()
  const order = [...missing.keys()].filter((catalogueId) => {
    if (app().rulesVersionLoaded(catalogueId)) return true
    remember(cold, catalogueEditionId(catalogueId) ?? '', () => []).push(catalogueId)
    return false
  })
  order.push(...[...cold.values()].flat())
  let deadline = performance.now() + 8
  let failure: { error: unknown } | undefined
  for (const catalogueId of order) {
    const positions = missing.get(catalogueId)!
    try {
      const rules = await app().rulesFor(catalogueId)
      const prices = positions.map((index) => (cache ? rosterPriceCache.get(keys[index]!) : undefined))
      const loaded = rules && prices.some((price) => !price) ? await app().catalogueFor(catalogueId) : null
      // Kept only when the catalogue just loaded is still the one the keys name, as a live refresh may land meanwhile.
      const keep = cache && (await catalogueRevision()) === revision
      for (const [position, index] of positions.entries()) {
        const input = savedRosterPriceInput(rosters[index]!)
        if (!prices[position]) await loadSavedVersions(loaded, input)
        if (performance.now() >= deadline) {
          await (background ? rest(BACKGROUND_REST_MS, undefined, { ref: false }) : yieldToEventLoop())
          deadline = performance.now() + 8
        }
        const roster = rosters[index]!
        const key = keys[index]!
        // Read after the yield, as another read may have priced the list meanwhile.
        const held = cache ? rosterVerdictCache.get(key) : undefined
        if (held) {
          values[index] = held
          continue
        }
        const priced = rules ? (prices[position] ?? calculateRosterAssessment(input, loaded, rules)) : null
        const assessment = rosterAssessment(roster, priced)
        values[index] = assessment
        if (keep) rosterVerdictCache.set(key, assessment)
      }
    } catch (error) {
      failure ??= { error }
    }
  }
  if (failure) throw failure.error
  return values
}

export async function heldRosterAssessments(rosters: readonly PricedRoster[]) {
  const revision = await catalogueRevision()
  return rosters.map((roster) => rosterVerdictCache.get(inputKey(roster, revision)))
}

export async function cachedRosterVerdictsFor(rosters: readonly Parameters<typeof cachedRosterPrice>[0][]) {
  return (await cachedRosterAssessmentsFor(rosters)).map((assessment) => assessment.verdict)
}
