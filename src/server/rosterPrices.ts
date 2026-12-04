import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { RecentlyUsed, remember } from '../core/collections'
import type { RosterPick } from '../core/roster'
import { withHeldVs } from '../core/savedPicks'
import { app } from './app'
import { calculateRosterAssessment, calculateRosterPrice, calculateRosterTotals, savedRosterPriceInput } from '../shared/pricing'
import { type RosterVerdict, rosterVerdict } from './rosterStatus'
import { type FieldedUnit, fieldedUnits } from '../core/fieldedUnits'

/**
 * A list's total and display name change only when the list or the catalogue
 * does, and both are in the key: `updatedAt` moves with every save and the revision
 * with every snapshot. A stale entry can therefore never be served, only evicted.
 */
const rosterTotalsCache = new RecentlyUsed<string, ReturnType<typeof calculateRosterTotals>>(10_000)

const revisionKey = (roster: { id: string; updatedAt: Date | number }, revision: string) =>
  `${roster.id}:${new Date(roster.updatedAt).getTime()}:${revision}`

const catalogueRevision = async () => (await app().factionIndexFor())?.revision ?? 'none'

/** The value `cache` already holds for each roster, by position, and the positions still to compute, by catalogue. */
function cachedByPosition<T>(
  rosters: readonly { id: string; updatedAt: Date | number; catalogueId: string }[],
  revision: string,
  cache: RecentlyUsed<string, T>,
) {
  const values: T[] = Array(rosters.length)
  const missing = new Map<string, number[]>()
  rosters.forEach((roster, index) => {
    const key = revisionKey(roster, revision)
    if (cache.has(key)) values[index] = cache.get(key)!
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
  const { values, missing } = cachedByPosition(rosters, revision, rosterTotalsCache)
  for (const [catalogueId, positions] of missing) {
    const loaded = await app().catalogueFor(catalogueId)
    const rules = await app().rulesFor(catalogueId)
    for (const index of positions) {
      const roster = rosters[index]!
      const totals = calculateRosterTotals(
        {
          catalogueId: roster.catalogueId,
          detachmentIds: roster.detachmentIds,
          disposition: roster.disposition,
          limit: roster.limit,
          units: roster.picks,
          waivedRules: roster.waivedRules,
        },
        loaded,
        rules,
        roster.name,
      )
      values[index] = totals
      rosterTotalsCache.set(revisionKey(roster, revision), totals)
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

/**
 * A served list priced as the editor prices it, each translation it was served standing in for the `vs` its pick lacks. Only
 * a list served one prices apart from its stored price, under a key of its own; any other reuses its stored price.
 */
export function cachedServedRosterPrice(roster: PricedRoster & { picks: readonly RosterPick[] }) {
  const picks: readonly RosterPick[] = roster.picks
  // A served pick carries a translation only where it holds no `vs` of its own.
  if (!picks.some((pick) => pick.translatedVs)) return cachedRosterPrice(roster)
  return pricedOnce(roster, ':held', savedRosterPriceInput({ ...roster, picks: picks.map(withHeldVs) }))
}

async function pricedOnce(roster: PricedRoster, variant: string, input: Parameters<typeof calculateRosterPrice>[0]) {
  const key = `${revisionKey(roster, await catalogueRevision())}${variant}`
  const cached = rosterPriceCache.get(key)
  if (cached !== undefined) return cached
  const [catalogue, rules] = await Promise.all([app().catalogueFor(roster.catalogueId), app().rulesFor(roster.catalogueId)])
  const held = rosterPriceCache.get(key)
  if (held !== undefined) return held
  const price = calculateRosterPrice(input, catalogue, rules)
  rosterPriceCache.set(key, price)
  return price
}

/** Library assessments keep points, verdicts and what Discover's loadout filters read, without retaining unit projections. */
type RosterAssessment = { verdict: RosterVerdict; points: number | null; fielded: FieldedUnit[] }
const rosterVerdictCache = new RecentlyUsed<string, RosterAssessment>(10_000)

export async function cachedRosterAssessmentsFor(rosters: readonly Parameters<typeof cachedRosterPrice>[0][]) {
  if (!rosters.length) return []
  const revision = await catalogueRevision()
  const { values, missing } = cachedByPosition(rosters, revision, rosterVerdictCache)
  // Without the rules source a list cannot be judged the way a battle judges it.
  await Promise.all(
    [...missing].map(async ([catalogueId, positions]) => {
      const prices = positions.map((index) => rosterPriceCache.get(revisionKey(rosters[index]!, revision)))
      const rules = await app().rulesFor(catalogueId)
      const loaded = rules && prices.some((price) => !price) ? await app().catalogueFor(catalogueId) : null
      let deadline = performance.now() + 8
      for (const [position, index] of positions.entries()) {
        const roster = rosters[index]!
        const key = revisionKey(roster, revision)
        const held = rosterVerdictCache.get(key)
        if (held) {
          values[index] = held
          continue
        }
        const priced = rules ? (prices[position] ?? calculateRosterAssessment(savedRosterPriceInput(roster), loaded, rules)) : null
        const builtAt = new Map(priced?.units.map((unit) => [unit.key, unit]))
        const assessment = {
          verdict: rosterVerdict(roster, priced),
          points: priced?.points ?? null,
          /** Whether every saved unit was built, so `points` is the list's whole cost rather than what today's data could price. */
          whole: priced !== null && roster.picks.every((_, at) => builtAt.has(at)),
          fielded: fieldedUnits(roster.picks, (at) => builtAt.get(at)),
        }
        values[index] = assessment
        rosterVerdictCache.set(key, assessment)
        if (performance.now() >= deadline) {
          await yieldToEventLoop()
          deadline = performance.now() + 8
        }
      }
    }),
  )
  return values
}

/** The assessments already held for these rosters, by position, so a caller fetches a roster's picks only to price a miss. */
export async function heldRosterAssessments(rosters: readonly { id: string; updatedAt: Date | number }[]) {
  const revision = await catalogueRevision()
  return rosters.map((roster) => rosterVerdictCache.get(revisionKey(roster, revision)))
}

export async function cachedRosterVerdictsFor(rosters: readonly Parameters<typeof cachedRosterPrice>[0][]) {
  return (await cachedRosterAssessmentsFor(rosters)).map((assessment) => assessment.verdict)
}
