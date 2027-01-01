import type { Cost, Detachment, Enhancement, Unit } from 'vs-data/points'
import type {
  AllegianceData,
  BattleSizeData,
  CoreAbility as PackageCoreAbility,
  DetachmentData,
  FactionData,
  FactsEnhancementData,
  ModelData,
  OptionData,
  UnitData,
  WargearData,
} from 'vs-data/roster'
import { z } from 'zod'

export type { Bounds, Counts, FactsEnhancementData as EnhancementData, OptionGroup, Per } from 'vs-data/roster'

/** Construction preserves slot links even with the package that only types Damaged links. */
export type CoreAbility =
  | Extract<PackageCoreAbility, { ability: 'damaged' }>
  | (Exclude<PackageCoreAbility, { ability: 'damaged' }> & { record?: { kind: 'ability'; id: string } })

export function vsDataReleaseAtLeast(release: string | undefined, minor: number): boolean {
  const version = /(?:^|-)v?(\d+)\.(\d+)\.\d+$/.exec(release ?? '')
  return Boolean(version && (Number(version[1]) > 1 || (Number(version[1]) === 1 && Number(version[2]) >= minor)))
}

export const vsDataRecordsSchema = z.record(z.string(), z.object({ name: z.string(), data: z.record(z.string(), z.unknown()) }))

/** Kept beside the release's summaries as `summaries/<rules version>.construction.json`. */
export const vsDataConstructionSchema = z.object({
  release: z.string(),
  rulesVersion: z.object({ edition: z.string(), update: z.string() }),
  definitions: z.record(z.string(), vsDataRecordsSchema),
  /** Units the rules version does not have, though other sources name them: no roster may hold them. */
  unavailable: z.array(z.string()).default([]),
  /** Only for a retired unit that names one, which a list holding the retired unit reads as. */
  replacements: z.record(z.string(), z.string()).optional(),
  points: z.array(z.record(z.string(), z.unknown())),
})
export type VsDataConstruction = z.infer<typeof vsDataConstructionSchema>

// The release's own verification has checked every shape below by the time a construction file is written.

type LinkedDetachmentData = DetachmentData & {
  /** By VS Data id, where the release links them. */
  rules?: string[]
}
type LinkedUnitData = Omit<UnitData, 'coreAbilities'> & {
  coreAbilities?: CoreAbility[]
  /** By VS Data id, where the release links them. */
  abilities?: string[]
  /** By VS Data id, where the release links them (vs-data#359). */
  armyRules?: string[]
}

// Mirrors VS Data's profiles.v1.schema.json: a field a gap names is left out, never guessed.
/** `reason` is `unrepresentable`, `no-source` or `no-target`. */
export type Gap = { field: string; reason: string }
export type InvulnerableSave = { roll: number; against?: 'ranged' | 'melee'; conditional?: true; summary?: string }
/** Of `models`, or of every model of `unit` without them. */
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
/** One occurrence, in the same position as its printed weapon keyword. */
export type WeaponMechanic =
  | { unresolved: true }
  | {
      mechanic: string
      rule: string
      amount?: number | { dice: number; sides: 3 | 6; bonus?: number }
      threshold?: number
      target?: { anyOf: string[] } | { noneOf: string[] }
    }

/** A weapon of several modes has one per mode, each naming its `wargear`. */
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
  mechanics?: WeaponMechanic[]
  /** The variant ability record each keyword reads, by the keyword as `keywords` prints it (vs-data#409). */
  keywordRules?: Record<string, string>
  /** A target must hold any one of these for the profile to be used, as a Hunter mode's. */
  onlyAgainst?: string[]
  /** The ordinary weapon profile this line replaces while all these abilities are held. */
  baseProfile?: string
  withAbilities?: string[]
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
    /** The joining unit must carry one of these. */
    withWargear?: string[]
    /** The joining unit must carry none of these. */
    withoutWargear?: string[]
  }
  shared?: string
}
/**
 * `insteadOf` is the units it stands in for as a bodyguard, `capacity` the attachments it takes, `withAnotherLeader` the
 * bodyguards it leads beside another leader, and `joins` the units it joins outside those roles.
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
 * Each selector is a keyword or a run of them; `byWounds` models take as many places as their Wounds whatever `selectors`
 * say, and ride only that way.
 */
export type TransportKeywordSets = (string[] | { unresolved: true })[]
type TransportSelectors = { selectors: string[]; selectorTerms?: TransportKeywordSets }
type TransportCap = TransportSelectors & { limit: number }

export type TransportPool = TransportSelectors & {
  limit: number
  count: 'models' | 'units'
  maxWounds?: number
  upTo?: TransportCap[]
  byWounds?: TransportCap[]
}
/** Holds while one of its models carries the wargear, or while the model itself stands. */
export type TransportCondition = ({ wargear: string; model?: undefined } | { model: string; wargear?: undefined }) & { pool: TransportPool }
export type TransportCapacity = {
  loads: TransportPool[][]
  whenEquipped?: TransportCondition[]
  excluded?: (Partial<TransportSelectors> & { moreWoundsThan?: number; except?: string[]; exceptTerms?: TransportKeywordSets })[]
  space?: (Partial<TransportSelectors> & { moreWoundsThan?: number; size: number })[]
  /** By model ID, for models no selector tells apart from the rest of their unit; read before `space`. */
  modelSpace?: { models: string[]; size: number }[]
}
export type TransportProfileData = {
  unit: string
  capacity?: TransportCapacity
  firingDeck?: number
  splitAbility?: string
  capacityAbility?: string
  gaps?: Gap[]
}

type PlainBase =
  | 'hull'
  | 'unique'
  | { flyingBase: 'large' | 'small'; diameter?: number }
  | { diameter: number; approximate?: true; flying?: true }
  | { length: number; width: number; approximate?: true; flying?: true }
/** `alternatives` are sizes the sources leave to the player. */
export type ModelBase = PlainBase | { alternatives: PlainBase[] }

/**
 * A fixed force a player takes whole, under its Detachment's ID; its units are no `unit` definitions, so no army is offered
 * them, and have no VS Data ID, so nothing may save one.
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
      /** Absent, as every field of the unit's datasheet is, from a release before VS Data recorded them. */
      profile?: Omit<UnitProfileData, 'unit' | 'models'>
    }[]
    keywords?: string[]
    /** Those of `keywords` the datasheet prints as faction keywords. */
    factionKeywords?: string[]
    coreAbilities?: CoreAbility[]
    /** The patrol's own units, by ID. */
    leads?: string[]
    /** In printed order; absent from a release before VS Data summarised them. */
    abilities?: PatrolRuleData[]
    /** Named as the models' `wargear` names them, with a profile for each mode and phase. */
    weapons?: { name: string; profiles: (Omit<WeaponProfileData, 'unit' | 'wargear'> & { name?: string })[] }[]
  }[]
  /** A player picks one; `default` marks the one selected until they do. */
  enhancements: { id?: string; name: string; default?: true }[]
  stratagems: string[]
  /** Its army rules, Detachment rule, Enhancements and Stratagems, in that order; absent as `abilities` is. */
  rules?: PatrolRuleData[]
}

/** An `ability` is one matched play shares, a `patrol-rule` the patrol's own, which no army's rules hold. */
export type PatrolRuleData = {
  kind: 'ability' | 'patrol-rule'
  id: string
  /** Absent, as the rest is, from a file written before a patrol's rules were read, which shows none of them. */
  name?: string
  ruleType?: string
  /** Typed in the summaries file as any other Stratagem's (`vsDataStratagemSchema`). */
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

/** `mix` gives the count of each model, by model ID, of a row priced by the models it holds. */
export type PointsCost = Cost
export type PointsSnapshot = {
  id: string
  factions: {
    id: string
    detachments: (Pick<Detachment, 'id' | 'dp'> & { enhancements: Omit<Enhancement, 'name'>[] })[]
    units: Unit[]
  }[]
}

/** Every unit's models, options and stat lines come in ID order. */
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
  /** The one its retirement names as its replacement, else itself. */
  current(unit: string): string
  /** The current update first and its Legends companion after it. */
  points: PointsSnapshot[]
  /** By ability id, from VS Data's effect blocks. */
  keywordChangesOf(ability: string): VsKeywordChanges | undefined
  /** False lets a rules version read every unit's keywords as they are. */
  changesKeywords: boolean
}

/**
 * Removals apply first; only a `held` grant is always the holder's, any other just keeping a removal off, and one naming
 * `recipients` is held by each unit they name, not the rule's holder (`detachmentKeywordsOf`).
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
