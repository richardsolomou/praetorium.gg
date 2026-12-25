import type { z } from 'zod'
import { app } from './app'
import { pickedSummariesFor, playedPicks, storedPlayedSummaries, type SummaryReading } from './armySummaries'
import type { playedArmiesSchema } from '../contracts/schemas'
import { fieldsUnits, matchesRosterAssessment, rosterAssessmentFilterActive } from '../core/rosterDiscovery'
import { facetActive } from '../core/listFilter'
import { fieldsLoadout, loadoutFilterActive } from '../core/fieldedUnits'
import { listedEntriesOf } from '../core/listedUnits'
import { againstFamilies, discoveryScope, inDiscoveryScope } from '../core/rosterDiscoveryScope'
import { matchesPlayedArmy, playedArmyFilterActive } from '../core/playedArmies'
import { listedFactions, listFactionsFor } from './listFactions'
import { withRosterEngagement } from './rosterEngagement'

type PlayedArmies = Parameters<typeof storedPlayedSummaries>[0]
type ArmySummary = NonNullable<Awaited<ReturnType<typeof storedPlayedSummaries>>[number]>

/**
 * Each army's stored summary, by position, where it answers for its battle as the public feed shows it to this reader now:
 * one priced at the battle's own revision, which every change to its log or seats moves, so its log would price the same.
 */
async function currentSummaries(armies: PlayedArmies, viewerId: string | null) {
  if (!armies.length) return []
  const [played, stored] = await Promise.all([
    app().repository.playedRevisionsForOperator([...new Set(armies.map((army) => army.battleId))], viewerId),
    storedPlayedSummaries(armies),
  ])
  const revisions = new Map(played.map(({ battleId, revision }) => [battleId, revision]))
  return armies.map((army, index) => (revisions.get(army.battleId) === army.revision ? stored[index] : undefined))
}

/**
 * Armies from finished battles anyone may watch, newest first, with their player and whether the
 * rules version they were fielded under fields them with today's data. Picks stay on the server.
 */
export async function playedArmiesPage(
  viewerId: string | null,
  { before, includeEngagement, ...filter }: z.infer<typeof playedArmiesSchema>,
  reading?: SummaryReading,
) {
  const instance = app()
  const [factionIndex, battleFactions] = await Promise.all([instance.factionIndexFor(), instance.battleFactionsFor()])
  const factions = factionIndex?.factions ?? []
  const indexed = await listedFactions(factions)
  if (!discoveryScope(filter, indexed)) return { armies: [], nextCursor: null }
  const played = filter.against ? { ...filter, against: againstFamilies(filter.against, factions) } : filter
  const now = Date.now()
  const filtered = playedArmyFilterActive(filter)
  // Whether an army's battle is still public decides before the army counts toward the page: told beside its stored
  // summary, or else from its battle's log, read once per army, whose picks serve the unit filter and its pricing.
  const summarised = new Map<object, ArmySummary>()
  const picked = new Map<object, NonNullable<Awaited<ReturnType<typeof playedPicks>>[number]>>()
  const summariesOf = async (armies: PlayedArmies) => {
    const unstored = armies.filter((army) => !summarised.has(army))
    const priced = await pickedSummariesFor(
      unstored,
      unstored.map((army) => picked.get(army)!),
      reading,
    )
    const found = new Map(unstored.map((army, index) => [army, priced[index]]))
    return armies.map((army) => summarised.get(army) ?? found.get(army))
  }
  const page = await instance.service.battleFeedService.playedArmies(viewerId, before, battleFactions, async (armies) => {
    const factionOf = await listFactionsFor(
      indexed,
      armies.flatMap((army) => [army.catalogueId, army.copied.catalogueId]),
    )
    const scoped = filtered
      ? armies.filter(
          (army) =>
            inDiscoveryScope(army.copied, filter, indexed) &&
            matchesPlayedArmy(army, played, now, (factionOf(army.catalogueId) ?? factionOf(army.copied.catalogueId))?.displayName),
        )
      : armies
    // The Unit filter reads the picks themselves, so it leaves every army to its log.
    const stored = facetActive(filter.unit) ? [] : await currentSummaries(scoped, viewerId)
    const unstored = scoped.filter((army, index) => {
      const summary = stored[index]
      if (summary) summarised.set(army, summary)
      return !summary
    })
    const fielded = await playedPicks(unstored, viewerId)
    for (const [index, army] of unstored.entries()) if (fielded[index]) picked.set(army, fielded[index])
    const shown = scoped.filter((army) => summarised.has(army) || picked.has(army))
    const fit = facetActive(filter.unit)
      ? shown.filter((army) =>
          fieldsUnits(
            filter.unit,
            picked.get(army)!.picks.map((pick) => pick.entryId),
            listedEntriesOf(indexed, army.copied),
          ),
        )
      : shown
    if (!rosterAssessmentFilterActive(filter) && !loadoutFilterActive(filter)) return fit
    const summaries = await summariesOf(fit)
    return fit.filter((army, index) => {
      const summary = summaries[index]
      return (
        summary !== null &&
        summary !== undefined &&
        matchesRosterAssessment(filter, summary) &&
        fieldsLoadout(filter, summary.fielded, listedEntriesOf(indexed, army.copied))
      )
    })
  })
  const summaries = await summariesOf(page.armies)
  const armies = page.armies.map(({ copied: _copied, battleId: _battleId, revision: _revision, ...army }, index) => ({
    ...army,
    points: summaries[index]?.points ?? null,
    problem: summaries[index]?.problem ?? null,
  }))
  return {
    armies: await withRosterEngagement(
      armies,
      (army) => ({ source: 'played', id: army.battle, playerId: army.player.id }),
      includeEngagement === true,
    ),
    nextCursor: page.nextCursor,
  }
}
