import { useQueries, useQuery } from '@tanstack/react-query'
import { isKotcLimit } from '../../../../core/battle'
import { battleCapacity } from '../../../../core/battleSeats'
import type { BattleView } from '../../../../core/battleView'
import { patrolIdOf, patrolVsId } from '../../../../core/combatPatrol'
import { groupBy } from '../../../../core/collections'
import { routeSlug } from '../../../../core/slug'
import { compareText } from '../../../../core/text'
import { detachmentPackOf } from '../../../../shared/battleRules'
import { catalogueFactionName } from '../../../../shared/factionNames'
import { frozenFaction } from '../../../../shared/frozenArmyRules'
import type { DetachmentPrimary } from '../../../../shared/rulesCards'
import { factionQuery, gameReferencesQuery } from '../../../queries'
import type { Side } from '../../../sides'

/**
 * The pack a battle plays whose primaries go by Detachment, as Combat Patrol's: each side picks its own primary
 * from it rather than taking one from a pairing of Force Dispositions.
 */
export function usePatrolPack(settings: Pick<BattleView['settings'], 'manual' | 'missionPackId'>) {
  const { data: references } = useQuery(gameReferencesQuery())
  // A reference download published before Detachment packs carries none, which reads as no such pack.
  return detachmentPackOf(settings, references ?? {})
}

/** Whether a battle can play such a pack: one army against one, outside King of the Colosseum, as the server refuses otherwise. */
export const patrolPlayable = (settings: Parameters<typeof battleCapacity>[0] & Pick<BattleView['settings'], 'limit'>) =>
  battleCapacity(settings) === 2 && !isKotcLimit(settings.limit)

/** Every name a side's armies' factions answer to, as a slug: none for a side with no list. */
function useSideFactions(side: Side) {
  const rosters = side.armies.map((army) => army.roster)
  return useQueries({
    queries: rosters.map((roster) => ({
      ...factionQuery(roster?.built?.catalogueId ?? ''),
      enabled: !roster?.frozenRules && Boolean(roster?.built?.catalogueId),
    })),
    combine: (results) =>
      results.flatMap((result, at) => {
        const frozen = rosters[at]?.frozenRules
        const faction = frozen ? frozenFaction(frozen) : result.data
        return faction ? [...new Set([faction.slug, faction.name, faction.displayName].map(routeSlug))] : []
      }),
  })
}

/**
 * The primaries a side picks its own from: those of its army's faction's Detachments. A side with no faction, as a guest's
 * or one with no list, or whose faction has none in the pack, picks from every faction's, grouped by faction.
 */
export function usePatrolChoices(pack: { primaries: readonly DetachmentPrimary[] } | undefined, side: Side) {
  const factions = useSideFactions(side)
  const primaries = pack?.primaries ?? []
  // VS Data names some factions as their books do, as Adeptus Astartes for Space Marines, so each is read under the
  // name the catalogue gives it too.
  const own = primaries.filter((primary) =>
    [vsFactionName(primary), catalogueFactionName(vsFactionName(primary))].some((name) => factions.includes(routeSlug(name))),
  )
  const offered = own.length ? own : primaries
  // The pack is a duel's, so a side has one army and at most one patrol.
  const listed = patrolIdOf(side.captain.roster?.built)
  return {
    /** The primary of the Combat Patrol the side's list takes, played until the side picks another. */
    listed: listed === null ? undefined : primaries.find((primary) => primary.detachment.id === patrolVsId(listed)),
    /** Only the side's own faction's, so the choice is among them alone. */
    own: own.length > 0,
    choices: offered,
    groups: [...groupBy(offered, (primary) => catalogueFactionName(vsFactionName(primary)))].toSorted(([left], [right]) =>
      compareText(left, right),
    ),
  }
}

const vsFactionName = (primary: DetachmentPrimary) => primary.faction?.name ?? primary.detachment.id.split('.')[0]!

/** What a picked primary is called by, since two Detachments can share one: its Detachment's name, where VS Data gives it. */
export const patrolLabel = (primary: DetachmentPrimary) =>
  primary.detachment.name ? `${primary.name} · ${primary.detachment.name}` : primary.name
