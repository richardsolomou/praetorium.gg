import type { ImportNames } from './importNames'
import type { Stratagem } from '../core/battleStratagems'
import { type DetachmentPack, type Mission, missionForIn, type MissionCard } from './rulesCards'
import type { DetachmentReference, DetachmentRulesDetail } from '../contracts/factions'
import type { MissionTwist } from '../contracts/missions'
import type { RuleDocument } from '../contracts/rules'
import type { Deployment, TerrainLayout, TerrainTemplate } from '../contracts/terrain'
export type LoadedRules = {
  /** Every name a faction answers to, against the one its rules are filed under. */
  factionKeys: Map<string, string>
  /** Book record IDs, absent from older downloads. */
  factionKeysByRecord?: ReadonlyMap<string, string>
  /** Older releases' unlisted cards recovered from their printed names, by the Detachment record that prints them. */
  legacyDetachmentStratagemIds?: ReadonlyMap<string, readonly string[]>
  /** Each child faction against the parent whose shared construction cards it may use. */
  /** By faction slug, then Detachment slug. */
  byDetachment: Map<string, Map<string, Stratagem[]>>
  /**
   * The Detachment Stratagems `byDetachment` files under no Detachment, by VS Data ID, as its own
   * release types each, then the base's: a Detachment's record can list one, and a battle plays it.
   */
  unfiledStratagems?: ReadonlyMap<string, Stratagem>
  /** With construction numbers from Game Datacards. */
  detachmentReferences: Map<string, Map<string, DetachmentReference>>
  detachmentDetails: Map<string, Map<string, DetachmentRulesDetail>>
  /** Player-facing, separate from BSData's technical catalogue labels. */
  factionNames: Map<string, string>
  factionIcons: Map<string, string>
  /** Offered to every army alongside whatever the Detachment brings. */
  core: Stratagem[]
  ruleDocuments: RuleDocument[]
  /** `type` is its label; its words are its VS Data summary. */
  coreDetails: { id: string; type: string | null }[]
  secondaries: MissionCard[]
  primaries: MissionCard[]
  /** Pack-qualified keys, with an unqualified legacy fallback. */
  missions: Map<string, Mission>
  /** By the slug of the pack that prints them. */
  missionTwists: ReadonlyMap<string, MissionTwist[]>
  /** The most one Fixed Secondary Mission card may score all battle, by pack. */
  fixedSecondaryCaps: ReadonlyMap<string, number>
  /** The packs whose primaries go by Detachment, which a battle has each side pick from. */
  detachmentPacks?: DetachmentPack[]
  /** By slug. */
  dispositions: Map<string, string>
  dispositionDetails: { id: string; name: string; text: string | null }[]
  deployments: Deployment[]
  terrainLayouts: TerrainLayout[]
  terrainTemplates: TerrainTemplate[]
  /** Whatever the dataset says about how settled these numbers are. */
  dataslate: string | null
  /**
   * Every spelling the official app gives the names a list holds, so imports read its other
   * languages.
   */
  importNames?: ImportNames
  /**
   * The official app's data build these rules come from, which an import names when a list was
   * exported from older data.
   */
  appDataBuild?: number
}
/** The twists and primaries change which primary a side plays, where a caller has them. */
export type BattleMissionRules = Pick<LoadedRules, 'missions' | 'fixedSecondaryCaps'> &
  Partial<Pick<LoadedRules, 'missionTwists' | 'primaries' | 'detachmentPacks'>>
export type BattleReadRules = Pick<
  LoadedRules,
  | 'missions'
  | 'fixedSecondaryCaps'
  | 'primaries'
  | 'secondaries'
  | 'missionTwists'
  | 'dispositions'
  | 'dispositionDetails'
  | 'deployments'
  | 'detachmentPacks'
>
/**
 * The one place a player-facing slug becomes the dataset's own name for a book, which keys the
 * rules maps.
 */
export const rulesFaction = (rules: Pick<LoadedRules, 'factionKeys'> | null | undefined, factionSlug: string) =>
  rules?.factionKeys?.get(factionSlug) ?? factionSlug
/** Derived from its disposition and the opposing one. */
export function missionFor(
  rules: BattleMissionRules,
  one: string | null,
  two: string | null,
  missionPackId: string | null,
): Mission | null {
  const mission = missionForIn(rules.missions, one, two, missionPackId)
  // The per-card ceiling belongs to the pack rather than the matchup, joined on here so everything
  // asking what a mission allows asks one object.
  return mission ? { ...mission, fixedSecondaryCap: rules.fixedSecondaryCaps?.get(mission.packId ?? '') ?? null } : null
}
