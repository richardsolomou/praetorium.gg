import { COMBAT_PATROL_MATCHUP_ID, COMBAT_PATROL_PACK_ID, KOTC_BATTLEFIELD_MATCHUP_IDS } from './terrain'

export const TERRAIN_GEOMETRY_VERSION = 16
export const PREVIOUS_TERRAIN_GEOMETRY_VERSION = 15

export const terrainReferenceKey = (matchupIds: readonly string[], version = TERRAIN_GEOMETRY_VERSION) =>
  ['terrain-references', version, ...matchupIds] as const

export const terrainMatchupIds = (dispositions: readonly string[]) => {
  if (dispositions.length !== 2) return []
  const [first, second] = dispositions
  return [...new Set([`${first}-vs-${second}`, `${second}-vs-${first}`])].toSorted()
}

export function terrainLayoutLabel(variant: number | null, index: number) {
  const number = variant ?? index + 1
  return number <= 26 ? String.fromCharCode(64 + number) : String(number)
}

/**
 * The Colosseum's and Combat Patrol's at King of the Colosseum, the Combat Patrol pack's own on
 * that pack, and otherwise the layouts printed for its two Force Dispositions.
 */
export function battlefieldMatchupIds(battle: { kotc: boolean; missionPackId: string | null }, dispositions: readonly string[]) {
  if (battle.kotc) return KOTC_BATTLEFIELD_MATCHUP_IDS
  if (battle.missionPackId === COMBAT_PATROL_PACK_ID) return [COMBAT_PATROL_MATCHUP_ID]
  return terrainMatchupIds(dispositions)
}
