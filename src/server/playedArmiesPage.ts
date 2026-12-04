import type { z } from 'zod'
import { app } from './app'
import { playedPicks, playedSummariesFor } from './armySummaries'
import type { playedArmiesSchema } from '../contracts/schemas'
import { fieldsUnits, matchesRosterAssessment, rosterAssessmentFilterActive } from '../core/rosterDiscovery'
import { facetActive } from '../core/listFilter'
import { fieldsLoadout, loadoutFilterActive } from '../core/fieldedUnits'
import { againstFamilies, discoveryScope, inDiscoveryScope } from '../core/rosterDiscoveryScope'
import { matchesPlayedArmy, playedArmyFilterActive } from '../core/playedArmies'
import { byId } from '../core/collections'
import { withRosterEngagement } from './rosterEngagement'

/**
 * Armies from finished battles anyone may watch, newest first, with their player and whether the
 * rules version they were fielded under fields them with today's data. Picks stay on the server.
 */
export async function playedArmiesPage(
  viewerId: string | null,
  { before, includeEngagement, ...filter }: z.infer<typeof playedArmiesSchema>,
) {
  const instance = app()
  const [factionIndex, battleFactions] = await Promise.all([instance.factionIndexFor(), instance.battleFactionsFor()])
  const factions = factionIndex?.factions ?? []
  if (!discoveryScope(filter, factions)) return { armies: [], nextCursor: null }
  const indexed = byId(factions)
  const played = filter.against ? { ...filter, against: againstFamilies(filter.against, factions) } : filter
  const now = Date.now()
  const page = await instance.service.battleFeedService.playedArmies(
    viewerId,
    before,
    battleFactions,
    playedArmyFilterActive(filter)
      ? async (armies) => {
          const scoped = armies.filter(
            (army) =>
              inDiscoveryScope(army.copied, filter, indexed) &&
              matchesPlayedArmy(army, played, now, (indexed.get(army.catalogueId) ?? indexed.get(army.copied.catalogueId))?.displayName),
          )
          // Picks are only in each battle's log, so they are read for the armies everything else kept.
          const fielded = facetActive(filter.unit) ? await playedPicks(scoped, viewerId) : []
          const fit = facetActive(filter.unit)
            ? scoped.filter((army, index) =>
                fieldsUnits(
                  filter.unit,
                  army.copied.catalogueId,
                  (fielded[index]?.picks ?? []).map((pick) => pick.entryId),
                ),
              )
            : scoped
          if (!rosterAssessmentFilterActive(filter) && !loadoutFilterActive(filter)) return fit
          const summaries = await playedSummariesFor(fit, viewerId)
          return fit.filter((army, index) => {
            const summary = summaries[index]
            return (
              summary !== null &&
              summary !== undefined &&
              matchesRosterAssessment(filter, summary) &&
              fieldsLoadout(filter, army.copied.catalogueId, summary.fielded)
            )
          })
        }
      : undefined,
  )
  const summaries = await playedSummariesFor(page.armies, viewerId)
  const armies = page.armies.flatMap(({ copied: _copied, battleId: _battleId, revision: _revision, ...army }, index) => {
    const summary = summaries[index]
    return summary ? [{ ...army, points: summary.points, problem: summary.problem }] : []
  })
  return {
    armies: await withRosterEngagement(
      armies,
      (army) => ({ source: 'played', id: army.battle, playerId: army.player.id }),
      includeEngagement === true,
    ),
    nextCursor: page.nextCursor,
  }
}
