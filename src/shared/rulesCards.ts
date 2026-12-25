import type { MissionSelectionKind } from '../core/missionSelections'
import type { MissionAction, WhenDrawn } from '../contracts/missions'
import type { MissionAward as Award } from '../core/scoring'

export type Mission = {
  id: string
  name: string
  roundCap: number | null
  gameCap: number | null
  secondaryRoundCap: number | null
  secondaryGameCap: number | null
  fixedSecondaryCap?: number | null
  source: string | null
  packId: string | null
  deploymentIds: string[]
  /**
   * Picked from a pack that gives primaries by Detachment, as Combat Patrol, which deals no
   * secondaries.
   */
  byDetachment?: true
}
/** `key` is its VS Data ID. */
export type MissionCard = {
  key: string
  name: string
  awards: Award[]
  actions: MissionAction[]
  whenDrawn: WhenDrawn | null
  selection?: MissionSelectionKind
}
/**
 * A primary a pack gives the army of one Detachment, whose VS Data ID starts with its faction's, so
 * its name and page are known only where a record exists.
 */
export type DetachmentPrimary = MissionCard & {
  detachment: { id: string; name: string | null; page: { factionId: string; detachmentId: string } | null }
  faction: { name: string; page: { factionId: string } | null } | null
}
/**
 * A pack whose primary each army takes by its Detachment, as Combat Patrol: each side plays its
 * patrol list's primary, or picks one, under the pack's caps on one of the pack's deployments.
 */
export type DetachmentPack = {
  id: string
  name: string
  /**
   * Optional for a reference download published before battles played the pack, which carries
   * neither.
   */
  roundCap?: number | null
  gameCap?: number | null
  /** Shown beside a total; optional for a download published before it. */
  secondaryGameCap?: number | null
  deploymentIds?: string[]
  primaries: DetachmentPrimary[]
}
export function missionForIn(
  missions: ReadonlyMap<string, Mission>,
  one: string | null,
  two: string | null,
  missionPackId: string | null,
): Mission | null {
  if (!one || !two) return null
  if (missionPackId) {
    const selected = missions.get(`${missionPackId}|${one}|${two}`)
    if (selected) return selected
    if ([...missions.keys()].some((key) => key.split('|').length === 3)) return null
  }
  return missions.get(`${one}|${two}`) ?? null
}
