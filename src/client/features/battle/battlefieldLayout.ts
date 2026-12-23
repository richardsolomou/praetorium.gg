import type { TerrainLayout } from '../../../contracts/terrain'
import { battlefieldMatchupIds } from '../../../contracts/terrainReference'
import { isKotcLimit } from '../../../core/battle'
import type { BattleView } from '../../../core/battleView'
import { sameMissionId } from '../../../core/legacyIds'
import { compareText } from '../../../core/text'

const legacyDispositions: Record<string, string> = {
  assets: 'priority-assets',
  disrupt: 'disruption',
  prio: 'priority-assets',
  purge: 'purge-the-foe',
  recon: 'reconnaissance',
  take: 'take-and-hold',
}

/** The matchup and layout number an ID from before the mission packs spells, as `bm-take-vs-recon-03` or `take-and-hold-mirror-3`. */
function legacyLayout(id: string): { dispositions: [string, string]; variant: number } | null {
  const [, left, right, number] = /^bm-([a-z]+)-vs-([a-z]+)-0([123])$/.exec(id) ?? []
  const first = legacyDispositions[left ?? '']
  const second = legacyDispositions[right ?? '']
  if (first && second) return { dispositions: [first, second], variant: Number(number) }
  const [, both, mirrorNumber] = /^([a-z-]+)-mirror-([123])$/.exec(id) ?? []
  return both ? { dispositions: [both, both], variant: Number(mirrorNumber) } : null
}

function namedLayout(id: string | null, layouts: readonly TerrainLayout[]): TerrainLayout | null {
  const named = layouts.find((layout) => sameMissionId(layout.id, id))
  if (named) return named
  const legacy = legacyLayout(id ?? '')
  if (!legacy) return null
  const matchup = legacy.dispositions.sort(compareText).join('|')
  const matches = layouts.filter(
    (layout) => layout.variant === legacy.variant && layout.matchupId.split('-vs-').sort(compareText).join('|') === matchup,
  )
  return matches.length === 1 ? matches[0]! : null
}

/**
 * The layout a battle was played on. The December 2026 Event Companion moved many layouts to another deployment and they
 * kept their IDs, so where the layout a saved ID names no longer has the saved deployment, the deployment decides: it is
 * the matchup's only layout on that deployment, or none, since a wrong map is worse than no map.
 */
export function battlefieldLayout(
  id: string | null,
  deployment: { id: string } | null | undefined,
  layouts: readonly TerrainLayout[] = [],
): TerrainLayout | null {
  const named = namedLayout(id, layouts)
  if (!named || !deployment) return null
  if (!named.deploymentId || sameMissionId(named.deploymentId, deployment.id)) return named
  const played = layouts.filter((layout) => layout.matchupId === named.matchupId && sameMissionId(layout.deploymentId, deployment.id))
  return played.length === 1 ? played[0]! : null
}

type MatchupView = {
  settings: Pick<BattleView['settings'], 'limit' | 'missionPackId'>
  players: readonly Pick<BattleView['players'][number], 'side' | 'disposition'>[]
}

/** The terrain matchups a battle's layouts come from: every seat on a side carries that side's card, so a 2v1 still plays one pair. */
export function battleMatchupIds(view: MatchupView): string[] {
  const sides = [...new Set(view.players.map((player) => player.side))]
  return battlefieldMatchupIds(
    { kotc: isKotcLimit(view.settings.limit), missionPackId: view.settings.missionPackId },
    sides.flatMap((side) => view.players.find((player) => player.side === side)?.disposition ?? []),
  )
}
