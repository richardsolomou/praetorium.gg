import { useQueries, useQuery } from '@tanstack/react-query'
import { isKotcLimit } from '../../../../core/battle'
import { battleCapacity } from '../../../../core/battleSeats'
import type { BattleView } from '../../../../core/battleView'
import { routeSlug } from '../../../../core/slug'
import { compareText } from '../../../../core/text'
import { frozenFaction } from '../../../../shared/frozenArmyRules'
import type { DetachmentPrimary } from '../../../../shared/rulesCards'
import { factionQuery, gameReferencesQuery } from '../../../queries'
import type { Side } from '../../../sides'

/**
 * The pack a guided battle plays whose primaries go by Detachment, as Combat Patrol's: each side picks its own primary
 * from it rather than taking one from a pairing of Force Dispositions. The server reads it the same way
 * (`detachmentPackOf`).
 */
export function usePatrolPack(settings: Pick<BattleView['settings'], 'manual' | 'missionPackId'>) {
  const { data: references } = useQuery(gameReferencesQuery())
  if (settings.manual || !settings.missionPackId) return undefined
  // A reference download published before Detachment packs carries none.
  return references?.detachmentPacks?.find((pack) => pack.id === settings.missionPackId)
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
  const factionOf = (primary: DetachmentPrimary) => routeSlug(primary.faction?.name ?? primary.detachment.id.split('.')[0]!)
  const own = primaries.filter((primary) => factions.includes(factionOf(primary)))
  const offered = own.length ? own : primaries
  const groups = new Map<string, DetachmentPrimary[]>()
  for (const primary of offered) {
    const name = primary.faction?.name ?? primary.detachment.id.split('.')[0]!
    groups.set(name, [...(groups.get(name) ?? []), primary])
  }
  return {
    /** Only the side's own faction's, so the choice is among them alone. */
    own: own.length > 0,
    choices: offered,
    groups: [...groups].toSorted(([left], [right]) => compareText(left, right)),
  }
}

/** What a picked primary is called by, since two Detachments can share one: its Detachment's name, where VS Data gives it. */
export const patrolLabel = (primary: DetachmentPrimary) =>
  primary.detachment.name ? `${primary.name} · ${primary.detachment.name}` : primary.name
