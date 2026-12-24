import { COMBAT_PATROL_MATCHUP_ID, COMBAT_PATROL_PACK_ID, KOTC_MATCHUP_ID, type TerrainLayout } from '../../../contracts/terrain'
import { battlefieldMatchupIds, terrainMatchupIds } from '../../../contracts/terrainReference'
import { isKotcLimit } from '../../../core/battle'
import type { BattleView } from '../../../core/battleView'
import { currentMissionId, sameMissionId } from '../../../core/legacyIds'
import { compareText } from '../../../core/text'

const legacyDispositions: Record<string, string> = {
  assets: 'priority-assets',
  disrupt: 'disruption',
  prio: 'priority-assets',
  purge: 'purge-the-foe',
  recon: 'reconnaissance',
  take: 'take-and-hold',
}

const dispositions = [...new Set(Object.values(legacyDispositions))]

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

/** The matchup a saved layout ID names, in the order terrain is loaded and downloaded by, or none for an ID of another form. */
function namedMatchupIds(id: string): string[] {
  const current = currentMissionId(id)
  if (current.startsWith(`${KOTC_MATCHUP_ID}-`)) return [KOTC_MATCHUP_ID]
  if (current.startsWith(`${COMBAT_PATROL_PACK_ID}.`)) return [COMBAT_PATROL_MATCHUP_ID]
  const printed = /\.(.+)-layout-[abc]$/.exec(current)?.[1]
  const pair =
    legacyLayout(current)?.dispositions ??
    dispositions.flatMap((left) => dispositions.map((right) => [left, right])).find((each) => each.join('-') === printed)
  return pair?.every((each) => dispositions.includes(each)) ? terrainMatchupIds(pair) : []
}

/**
 * The matchups to load to draw a saved layout: the ones on offer, unless its ID names another, as a King of the Colosseum
 * battle saved on a Chapter Approved layout does. Only for drawing what was saved: a layout loaded this way is never offered.
 */
export function savedMatchupIds(layoutId: string | null, offered: string[]): string[] {
  const named = layoutId ? namedMatchupIds(layoutId) : []
  return named.every((id) => offered.includes(id)) ? offered : named
}
