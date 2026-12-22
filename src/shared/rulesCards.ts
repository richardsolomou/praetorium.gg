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
  /** A primary the side picked from a pack that gives them by Detachment, as Combat Patrol, which deals no secondaries. */
  byDetachment?: true
}
/** A mission card by its VS Data ID, whose summary players read. */
export type MissionCard = {
  key: string
  name: string
  awards: Award[]
  actions: MissionAction[]
  whenDrawn: WhenDrawn | null
  selection?: MissionSelectionKind
}
/**
 * A primary a pack gives the army of one Detachment, as Combat Patrol's are. VS Data names the Detachment by an ID whose
 * first part is its faction's, so its name and page are known only where a record exists; the faction is shown by its
 * record's name, with its reference page where the reference lists it.
 */
export type DetachmentPrimary = MissionCard & {
  detachment: { id: string; name: string | null; page: { factionId: string; detachmentId: string } | null }
  faction: { name: string; page: { factionId: string } | null } | null
}
/**
 * A pack whose primary each army takes by its Detachment rather than by a pairing of force dispositions, as Combat Patrol.
 * No list can buy one of its Detachments, so a battle on it has each side pick its primary, and plays it under the pack's
 * caps on one of the pack's deployments.
 */
export type DetachmentPack = {
  id: string
  name: string
  /** Optional for a reference download published before battles played the pack, which carries neither. */
  roundCap?: number | null
  gameCap?: number | null
  /** What the pack lets secondaries bank all battle, shown beside a total; optional for a download published before it. */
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
