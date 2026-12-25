import type { PraetoriumService } from './service'
import { cachedRosterAssessmentsFor } from './rosterPrices'

type PlayedArmy = NonNullable<Awaited<ReturnType<PraetoriumService['battleFeedService']['playedArmy']>>>

/** An army as Discover lists it, without the copy a player would save, beside what it fielded. */
export async function pricedPlayedArmy(found: PlayedArmy) {
  const { points, verdict, fielded } = (
    await cachedRosterAssessmentsFor([
      {
        ...found,
        ...found.copy,
        id: `${found.battle}:${found.player.id}`,
        updatedAt: found.playedAt,
        optionalRules: [],
        borrowedDetachmentId: null,
      },
    ])
  )[0]!
  const { copied: _copied, copy: _copy, ...army } = found
  return { army: { ...army, points, problem: verdict.problem }, fielded }
}
