import type { z } from 'zod'
import { app } from './app'
import { pickedSummariesFor, playedPicks, type SummaryReading } from './armySummaries'
import type { playedArmiesSchema } from '../contracts/schemas'
import { fieldsUnits, matchesRosterAssessment, rosterAssessmentFilterActive } from '../core/rosterDiscovery'
import { facetActive } from '../core/listFilter'
import { fieldsLoadout, loadoutFilterActive } from '../core/fieldedUnits'
import { listedEntriesOf } from '../core/listedUnits'
import { againstFamilies, discoveryScope, inDiscoveryScope } from '../core/rosterDiscoveryScope'
import { matchesPlayedArmy, playedArmyFilterActive } from '../core/playedArmies'
import { listedFactions, listFactionsFor } from './listFactions'
import { withRosterEngagement } from './rosterEngagement'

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
  // What each army's battle log built, read once per army: whether its battle is still public decides before the army
  // counts toward the page, and its picks serve the unit filter and its pricing.
  const picked = new Map<object, NonNullable<Awaited<ReturnType<typeof playedPicks>>[number]>>()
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
    const fielded = await playedPicks(scoped, viewerId)
    const shown = scoped.filter((army, index) => {
      const read = fielded[index]
      if (read) picked.set(army, read)
      return read !== null && read !== undefined
    })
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
    const summaries = await pickedSummariesFor(
      fit,
      fit.map((army) => picked.get(army)!),
      reading,
    )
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
  const summaries = await pickedSummariesFor(
    page.armies,
    page.armies.map((army) => picked.get(army)!),
    reading,
  )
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
