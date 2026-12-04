import { ARMY_SUMMARIES_MAX, type ArmySummary } from '../core/armySummaries'
import { catalogueEditionId } from '../core/catalogueEdition'
import { chunks } from '../core/collections'
import { playedPriceable } from '../core/playedArmies'
import type { RosterPick } from '../core/roster'
import { app } from './app'
import { cachedRosterAssessmentsFor, heldRosterAssessments } from './rosterPrices'
import { reportServerFailure } from './serverTelemetry'

type Priceable = Parameters<typeof cachedRosterAssessmentsFor>[0][number]
/** A list as its summary is kept: by roster ID or `<battle token>:<player ID>`, whose it is, and its save or play. */
type Listed = { id: string; userId: string; updatedAt: number; catalogueId: string }
type PlayedArmies = Parameters<ReturnType<typeof app>['service']['battleFeedService']['playedArmyPicks']>[0]

/** Armies whose battle logs one read fetches, well under the product database's cap on battles per read. */
const PICKS_BATCH = 100

/** What each finished battle fielded, which never changes, by `battle:player`. */
const fieldedPicks = new Map<string, { picks: readonly RosterPick[]; fieldedAt?: number }>()

const summaryOf = ({ points, verdict, fielded }: Awaited<ReturnType<typeof cachedRosterAssessmentsFor>>[number]): ArmySummary => ({
  points,
  problem: verdict.problem,
  fielded,
})

async function currentRulesVersions() {
  const factions = (await app().factionIndexFor())?.factions ?? []
  return new Set(factions.flatMap((faction) => (faction.isDefault && faction.edition ? [faction.edition.id] : [])))
}

/**
 * Each list's summary, by position. A list on the current rules version is priced, since a points update reprices it;
 * one on an earlier version reads the summary stored for its save or play, so showing it never loads that version, and is
 * priced and stored only when none is. `priceable` reads what pricing needs for the lists that come to it.
 */
export async function armySummariesFor<T extends Listed>(
  lists: readonly T[],
  priceable: (lists: T[]) => Promise<Priceable[]>,
): Promise<ArmySummary[]> {
  if (!lists.length) return []
  const summaries = (await heldRosterAssessments(lists)).map((held) => held && summaryOf(held))
  const current = await currentRulesVersions()
  const earlier = (list: T) => {
    const version = catalogueEditionId(list.catalogueId)
    return version !== null && !current.has(version)
  }
  const unread = lists.flatMap((list, index) => (!summaries[index] && earlier(list) ? [index] : []))
  for (const batch of chunks(unread, ARMY_SUMMARIES_MAX)) {
    const stored = new Map((await app().repository.armySummaries(batch.map((index) => lists[index]!.id))).map((row) => [row.key, row]))
    for (const index of batch) {
      const row = stored.get(lists[index]!.id)
      if (row?.updatedAt === lists[index]!.updatedAt) summaries[index] = { points: row.points, problem: row.problem, fielded: row.fielded }
    }
  }
  const missing = lists.flatMap((_, index) => (summaries[index] ? [] : [index]))
  if (!missing.length) return summaries as ArmySummary[]
  const assessed = await cachedRosterAssessmentsFor(await priceable(missing.map((index) => lists[index]!)))
  for (const [at, index] of missing.entries()) summaries[index] = summaryOf(assessed[at]!)
  const kept = missing.flatMap((index) => {
    const { id: key, userId, updatedAt } = lists[index]!
    return earlier(lists[index]!) ? [{ key, userId, updatedAt, ...summaries[index]! }] : []
  })
  for (const batch of chunks(kept, ARMY_SUMMARIES_MAX))
    void app()
      .repository.storeArmySummaries(batch)
      .catch((error: unknown) => reportServerFailure({ event: 'army_summaries_store_failed', error }, 'warn'))
  return summaries as ArmySummary[]
}

/** The picks each army fielded, read from its battle's log the first time it is asked for. */
export async function playedPicks(armies: PlayedArmies) {
  const keyOf = (army: PlayedArmies[number]) => `${army.battle}:${army.player.id}`
  const unread = armies.filter((army) => !fieldedPicks.has(keyOf(army)))
  for (const batch of chunks(unread, PICKS_BATCH)) {
    const read = await app().service.battleFeedService.playedArmyPicks(batch)
    for (const [index, army] of batch.entries()) fieldedPicks.set(keyOf(army), read[index]!)
  }
  return armies.map((army) => fieldedPicks.get(keyOf(army))!)
}

/** Each finished battle's army's summary, by position; only an army priced now has its battle's log read. */
export const playedSummariesFor = (armies: PlayedArmies) =>
  armySummariesFor(
    armies.map((army) => ({
      id: `${army.battle}:${army.player.id}`,
      userId: army.player.id,
      updatedAt: army.playedAt,
      catalogueId: army.catalogueId,
      army,
    })),
    async (missed) => {
      const picked = await playedPicks(missed.map(({ army }) => army))
      return missed.map(({ army }, index) => playedPriceable(army, picked[index]!))
    },
  )
