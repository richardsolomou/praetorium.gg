import type { Cost, Detachment, Enhancement, Unit } from 'vs-data/points'
import type {
  AllegianceData,
  BattleSizeData,
  CoreAbility,
  DetachmentData,
  FactionData,
  FactsEnhancementData,
  ModelData,
  OptionData,
  UnitData,
  WargearData,
} from 'vs-data/roster'
import { z } from 'zod'

export type { Bounds, CoreAbility, Counts, FactsEnhancementData as EnhancementData, OptionGroup, Per } from 'vs-data/roster'

/** One kind's records in a construction file, by ID. */
export const vsDataRecordsSchema = z.record(z.string(), z.object({ name: z.string(), data: z.record(z.string(), z.unknown()) }))

/**
 * What list building and datasheets read from one rules version's VS Data release: every roster definition and datasheet
 * profile by kind and ID, with its name, the Enhancements by their rule facts, the units it marks absent or retired and
 * their replacements, and the points snapshots. Kept beside
 * the release's summaries as `summaries/<rules version>.construction.json`.
 */
export const vsDataConstructionSchema = z.object({
  release: z.string(),
  rulesVersion: z.object({ edition: z.string(), update: z.string() }),
  definitions: z.record(z.string(), vsDataRecordsSchema),
  /** Units the rules version does not have, though other sources name them: no roster may hold them. */
  unavailable: z.array(z.string()).default([]),
  /** The one unit each retired unit is replaced by, where it names one, which a list holding the retired unit reads as. */
  replacements: z.record(z.string(), z.string()).optional(),
  points: z.array(z.record(z.string(), z.unknown())),
})
export type VsDataConstruction = z.infer<typeof vsDataConstructionSchema>

// The release's own verification has checked every shape below by the time a construction file is written.

/** A Detachment, with what `writeVsDataConstruction` links it to. */
type LinkedDetachmentData = DetachmentData & {
  /** Its detachment rules, by VS Data id, where the release links them. */
  rules?: string[]
}
/** A unit, with what `writeVsDataConstruction` links it to. */
type LinkedUnitData = UnitData & {
  /** Its datasheet's own unit abilities, by VS Data id, where the release links them. */
  abilities?: string[]
  /** The army rules its datasheet prints, by VS Data id, where the release links them (vs-data#359). */
  armyRules?: string[]
}

// The profile shapes mirror VS Data's profiles.v1.schema.json: a field a gap names is left out, never guessed.
/** A field VS Data leaves out, and why: `unrepresentable`, `no-source` or `no-target`. */
export type Gap = { field: string; reason: string }
export type InvulnerableSave = { roll: number; against?: 'ranged' | 'melee'; conditional?: true; summary?: string }
/** One stat line: of `models`, or of every model of `unit` without them. */
export type UnitProfileData = {
  unit: string
  models?: string[]
  movement?: number | { atLeast: number } | null
  toughness?: number
  save?: number
  wounds?: number
  leadership?: number
  objectiveControl?: number | null
  invulnerableSave?: InvulnerableSave | InvulnerableSave[]
  baseSize?: unknown
  gaps?: Gap[]
}
/** One mode of a weapon as `unit`'s datasheet prints it; a weapon of several modes has one per mode, each naming its `wargear`. */
export type WeaponProfileData = {
  unit: string
  wargear?: string
  range?: number | 'melee'
  attacks?: number | string
  skill?: number | null
  strength?: number
  armourPenetration?: number
  damage?: number | string
  keywords?: string[]
  /** The weapon ability record each keyword reads where it is a variant, by the keyword as `keywords` prints it (vs-data#409). */
  keywordRules?: Record<string, string>
  /** The target keywords, any one of which a target must hold for the profile to be used, as a Hunter mode's. */
  onlyAgainst?: string[]
  gaps?: Gap[]
}
export type ConditionalAttachment = {
  role: 'leads' | 'supports'
  units?: string[]
  keywords?: string[]
  excludedKeywords?: string[]
  when?: {
    faction?: string
    detachment?: string
    withoutDetachment?: string
    withUnit?: string
    withoutUnit?: string
    /** Wargear the joining unit must carry one of, by ID. */
    withWargear?: string[]
    /** Wargear the joining unit must carry none of, by ID. */
    withoutWargear?: string[]
  }
  shared?: string
}
/**
 * The units `unit` may join as a Leader or a support attachment, in any roster or only under `conditional`; as a
 * bodyguard, the units it stands in for (`insteadOf`) and the attachments it takes (`capacity`); as a leader, the
 * bodyguards it leads beside another leader (`withAnotherLeader`); and the units it joins outside those roles (`joins`).
 */
export type AttachmentData = {
  unit: string
  leads?: string[]
  supports?: string[]
  conditional?: ConditionalAttachment[]
  insteadOf?: { units: string[]; role?: 'leads' | 'supports'; keywords?: string[]; excludedKeywords?: string[] }[]
  capacity?: {
    leads?: number
    supports?: number
    startingStrength?: number
    distinct?: true
    limits?: { keywords: string[]; max: number }[]
  }
  withAnotherLeader?: { units: string[]; besideUnits?: string[]; besideKeywords?: string[] }[]
  joins?: { units?: string[]; keywords?: string[]; ledBy?: string[]; required?: true; exclusive?: string[] }[]
  gaps?: Gap[]
}
/**
 * One allowance of a load: up to `limit` models or units matching any of `selectors`, each a keyword or a run of them,
 * of which at most each `upTo` entry's `limit` models match its selectors. Each `byWounds` entry seats up to `limit` more
 * models in it that match its own selectors, whatever `selectors` say, each taking as many of its places as its Wounds; a
 * model that matches one rides only that way.
 */
export type TransportPool = {
  limit: number
  count: 'models' | 'units'
  selectors: string[]
  maxWounds?: number
  upTo?: { limit: number; selectors: string[] }[]
  byWounds?: { limit: number; selectors: string[] }[]
}
/** A pool that replaces a transport's first while one of its models carries the wargear, or while the model itself stands. */
export type TransportCondition = ({ wargear: string; model?: undefined } | { model: string; wargear?: undefined }) & { pool: TransportPool }
/** The transport's alternative loads, refusals, places a model takes, and pools that replace the first with some wargear. */
export type TransportCapacity = {
  loads: TransportPool[][]
  whenEquipped?: TransportCondition[]
  excluded?: { selectors?: string[]; moreWoundsThan?: number; except?: string[] }[]
  space?: { selectors?: string[]; moreWoundsThan?: number; size: number }[]
  /** The places of models no selector tells apart from the rest of their unit, by model ID; read before `space`. */
  modelSpace?: { models: string[]; size: number }[]
}
export type TransportProfileData = { unit: string; capacity?: TransportCapacity; firingDeck?: number; gaps?: Gap[] }

type PlainBase =
  | 'hull'
  | 'unique'
  | { flyingBase: 'large' | 'small'; diameter?: number }
  | { diameter: number; approximate?: true; flying?: true }
  | { length: number; width: number; approximate?: true; flying?: true }
/** The base a kind of model stands on, or the sizes the sources leave to the player. */
export type ModelBase = PlainBase | { alternatives: PlainBase[] }

/**
 * A Combat Patrol: a fixed force a player takes whole, under the ID of its Detachment. Its units are no `unit` definitions,
 * so no army is offered them, and VS Data keeps no unit's ID, so nothing may save one.
 */
export type CombatPatrolData = {
  units: {
    id: string
    name: string
    /** On the one unit that holds the Warlord. */
    warlord?: true
    models: {
      name: string
      count: number
      wargear: { name: string; count: number }[]
      /** Those the model has beyond its unit's. */
      keywords?: string[]
      /** Its stat line. Absent, as every field of the unit's datasheet is, from a release before VS Data recorded them. */
      profile?: Omit<UnitProfileData, 'unit' | 'models'>
    }[]
    keywords?: string[]
    /** Those of `keywords` the datasheet prints as faction keywords. */
    factionKeywords?: string[]
    coreAbilities?: CoreAbility[]
    /** The patrol's units it can join as a Leader, by ID. */
    leads?: string[]
    /** The datasheet's other abilities, in printed order. Absent from a release before VS Data summarised them. */
    abilities?: PatrolRuleData[]
    /** Each weapon of its models by the name their `wargear` gives it, with a profile for each mode and each phase it is used in. */
    weapons?: { name: string; profiles: (Omit<WeaponProfileData, 'unit' | 'wargear'> & { name?: string })[] }[]
  }[]
  /** The Enhancements a player picks one of; `default` marks the one selected until they do. */
  enhancements: { id?: string; name: string; default?: true }[]
  stratagems: string[]
  /** Its army rules, Detachment rule, Enhancements and Stratagems, in that order. Absent as `abilities` is. */
  rules?: PatrolRuleData[]
}

/**
 * A rule a patrol names, with what `writeVsDataConstruction` reads of its record beyond its words: an `ability` matched play
 * shares, or a `patrol-rule` of the patrol's own, which no army's rules hold.
 */
export type PatrolRuleData = {
  kind: 'ability' | 'patrol-rule'
  id: string
  /** Absent, as the rest is, from a file written before a patrol's rules were read, which shows none of them. */
  name?: string
  ruleType?: string
  /** A Stratagem's cost and timing, as the summaries file types any other's (`vsDataStratagemSchema`). */
  stratagem?: unknown
}

type DataOf = {
  faction: FactionData
  'battle-size': BattleSizeData
  detachment: LinkedDetachmentData
  enhancement: FactsEnhancementData
  unit: LinkedUnitData
  model: ModelData
  'roster-option': OptionData
  wargear: WargearData
  allegiance: AllegianceData
  'unit-profile': UnitProfileData
  'weapon-profile': WeaponProfileData
  attachment: AttachmentData
  'transport-profile': TransportProfileData
  'combat-patrol': CombatPatrolData
}
export type DefinitionKind = keyof DataOf
export type Definition<K extends DefinitionKind = DefinitionKind> = { id: string; name: string; data: DataOf[K] }

/** A cost row; `mix` gives the count of each model, by model ID, of a row priced by the models it holds. */
export type PointsCost = Cost
/** What prices read of a VS Data points snapshot. */
export type PointsSnapshot = {
  id: string
  factions: {
    id: string
    detachments: (Pick<Detachment, 'id' | 'dp'> & { enhancements: Omit<Enhancement, 'name'>[] })[]
    units: Unit[]
  }[]
}

/** One rules version's roster definitions and profiles, by kind and ID, with every unit's models, options and stat lines in ID order. */
export type VsDataDefinitions = {
  release: string
  get<K extends DefinitionKind>(kind: K, id: string): Definition<K> | undefined
  all<K extends DefinitionKind>(kind: K): Definition<K>[]
  modelsOf(unit: string): Definition<'model'>[]
  optionsOf(unit: string): Definition<'roster-option'>[]
  unitProfilesOf(unit: string): Definition<'unit-profile'>[]
  weaponProfilesOf(unit: string): Definition<'weapon-profile'>[]
  /** Units the rules version does not have, though other sources name them. */
  unavailable: ReadonlySet<string>
  /** The unit a saved ID reads as: the one its retirement names as its replacement, else itself. */
  current(unit: string): string
  /** The points snapshots, the current update first and its Legends companion after it. */
  points: PointsSnapshot[]
  /** The keywords an ability takes away and gives, by its id, from VS Data's effect blocks. */
  keywordChangesOf(ability: string): VsKeywordChanges | undefined
  /** Whether any ability gives or takes away a keyword, so a rules version without one reads every unit's keywords as they are. */
  changesKeywords: boolean
}

/**
 * The keywords one ability takes away and gives, each to its `recipient`; the removals apply first. A grant `held` is a
 * keyword the holder always has; any other only keeps a removal off, as an ability of that name or one held under a condition.
 * One naming `recipients`, as a Detachment rule does, is held by each unit they name, not by the rule's holder
 * (`detachmentKeywordsOf`).
 */
export type VsKeywordChanges = {
  removed: readonly { keyword: string; recipient: string }[]
  granted: readonly { keyword: string; recipient: string; held?: true; recipients?: readonly string[] }[]
}

export function vsDataDefinitions(
  construction: VsDataConstruction,
  keywordChanges: ReadonlyMap<string, VsKeywordChanges> = new Map(),
): VsDataDefinitions {
  const byKind = new Map(
    Object.entries(construction.definitions).map(([kind, records]) => [
      kind,
      new Map(Object.entries(records).map(([id, record]) => [id, { id, name: record.name, data: record.data }])),
    ]),
  )
  const ofUnit = (kind: 'model' | 'roster-option' | 'unit-profile' | 'weapon-profile') => {
    const found = new Map<string, Definition[]>()
    for (const definition of [...(byKind.get(kind)?.values() ?? [])].toSorted((left, right) => (left.id < right.id ? -1 : 1))) {
      const unit = definition.data.unit as string
      found.set(unit, [...(found.get(unit) ?? []), definition])
    }
    return found
  }
  const models = ofUnit('model')
  const options = ofUnit('roster-option')
  const unitProfiles = ofUnit('unit-profile')
  const weaponProfiles = ofUnit('weapon-profile')
  return {
    release: construction.release,
    get: <K extends DefinitionKind>(kind: K, id: string) => byKind.get(kind)?.get(id) as Definition<K> | undefined,
    all: <K extends DefinitionKind>(kind: K) => [...(byKind.get(kind)?.values() ?? [])] as Definition<K>[],
    modelsOf: (unit) => (models.get(unit) ?? []) as Definition<'model'>[],
    optionsOf: (unit) => (options.get(unit) ?? []) as Definition<'roster-option'>[],
    unitProfilesOf: (unit) => (unitProfiles.get(unit) ?? []) as Definition<'unit-profile'>[],
    weaponProfilesOf: (unit) => (weaponProfiles.get(unit) ?? []) as Definition<'weapon-profile'>[],
    unavailable: new Set(construction.unavailable),
    current: (unit) => construction.replacements?.[unit] ?? unit,
    points: construction.points as PointsSnapshot[],
    keywordChangesOf: (ability) => keywordChanges.get(ability),
    changesKeywords: keywordChanges.size > 0,
  }
}
