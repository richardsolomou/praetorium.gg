import type { z } from 'zod'
import { app } from './app'
import { cachedRosterAssessmentsFor, heldRosterAssessments } from './rosterPrices'
import type { playedArmiesSchema } from '../contracts/schemas'
import { fieldsUnits, matchesRosterAssessment, rosterAssessmentFilterActive } from '../core/rosterDiscovery'
import { facetActive } from '../core/listFilter'
import { fieldsLoadout, loadoutFilterActive } from '../core/fieldedUnits'
import { againstFamilies, discoveryScope, inDiscoveryScope } from '../core/rosterDiscoveryScope'
import { matchesPlayedArmy, playedArmyFilterActive } from '../core/playedArmies'
import { copiedArmy } from '../core/rosterCopies'
import type { RosterPick } from '../core/roster'
import { byId } from '../core/collections'
import { withRosterEngagement } from './rosterEngagement'

/** A played army as a saved roster prices, under the ID its assessment is kept by. */
export const playedPriceable = <
  T extends { catalogueId: string; detachmentIds: readonly string[]; playedAt: number; battle: string; player: { id: string } },
>(
  army: T,
  fielded: { picks: readonly RosterPick[]; fieldedAt?: number },
) => ({
  ...copiedArmy({ ...army, picks: fielded.picks, playedAt: fielded.fieldedAt ?? army.playedAt }),
  id: `${army.battle}:${army.player.id}`,
  updatedAt: army.playedAt,
  optionalRules: [],
  borrowedDetachmentId: null,
})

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
  // Most armies were priced by an earlier read under this catalogue, so only the rest have their battles' logs read for picks.
  const assess = async (armies: Parameters<typeof instance.service.battleFeedService.playedArmyPicks>[0]) => {
    const priceable = armies.map((army) => ({ id: `${army.battle}:${army.player.id}`, updatedAt: army.playedAt }))
    const held = await heldRosterAssessments(priceable)
    const unpriced = armies.filter((_, index) => !held[index])
    const fielded = await instance.service.battleFeedService.playedArmyPicks(unpriced)
    const priced = await cachedRosterAssessmentsFor(unpriced.map((army, index) => playedPriceable(army, fielded[index]!)))
    let next = 0
    return held.map((assessment) => assessment ?? priced[next++]!)
  }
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
          const fielded = facetActive(filter.unit) ? await instance.service.battleFeedService.playedArmyPicks(scoped) : []
          const fit = facetActive(filter.unit)
            ? scoped.filter((army, index) =>
                fieldsUnits(
                  filter.unit,
                  army.copied.catalogueId,
                  fielded[index]!.picks.map((pick) => pick.entryId),
                ),
              )
            : scoped
          if (!rosterAssessmentFilterActive(filter) && !loadoutFilterActive(filter)) return fit
          const assessments = await assess(fit)
          return fit.filter((army, index) => {
            const { points, verdict, fielded } = assessments[index]!
            return (
              matchesRosterAssessment(filter, { points, problem: verdict.problem }) &&
              fieldsLoadout(filter, army.copied.catalogueId, fielded)
            )
          })
        }
      : undefined,
  )
  const assessments = await assess(page.armies)
  const armies = page.armies.map(({ copied: _copied, battleId: _battleId, ...army }, index) => ({
    ...army,
    points: assessments[index]!.points,
    problem: assessments[index]!.verdict.problem,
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
