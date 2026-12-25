import { z } from 'zod'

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

// The shapes below mirror VS Data's definitions.v2.schema.json and points.v1.schema.json, which the release's own
// verification has checked by the time a construction file is written.

/** How many of each wargear ID. */
export type Counts = Record<string, number>
/** Holds for a roster of `faction`, with `detachment`, whose units name `warlord`; `allegiance` only for the unit that took it. */
/** `allegiance` and `wargear` hold only in a unit's conditional keywords, for a unit that took that allegiance or carries that wargear. */
export type When = { faction?: string; detachment?: string; warlord?: string; allegiance?: string; wargear?: string }
type RosterBounds = { min?: number; max?: number }
/**
 * At most `max` units with all `keywords`, or matching any one of `anyOf`, and with `exclusive` units that all fit one
 * alternative; `keywords` then lists every keyword the alternatives name (VS Data's `UnitLimit`).
 */
export type UnitLimit = RosterBounds & {
  keywords: string[]
  anyOf?: string[][]
  exclusive?: true
  detachments?: (RosterBounds & { detachment: string })[]
}
export type AllyLimit = { keywords: string[]; battleSize: string; max: number; free?: { keywords: string[]; per: string[] }[] }
export type Ally = {
  units: string[]
  detachments?: string[]
  points?: { battleSize: string; max: number }[]
  limits?: AllyLimit[]
  oneLimit?: true
  enhancements?: true
}
/**
 * `excludedDetachments` are its parent's Detachments its rosters may not take. With `withoutDetachments`, its rosters take
 * none, their Warlord is one of its `warlords`, and `dispositions` are their force dispositions.
 */
export type FactionData = {
  /** Its army rules, by VS Data id, which the release files under the faction's id. */
  armyRules?: string[]
  unitLimits?: UnitLimit[]
  parent?: string
  excludedUnits?: string[]
  excludedDetachments?: string[]
  withoutDetachments?: { warlords: string[]; dispositions?: string[] }
  allies?: Ally[]
}
export type BattleSizeData = { points: number; detachmentPoints?: number; enhancements?: number; duplicates?: number }
export type DetachmentData = {
  faction: string
  /** Its detachment rules, by VS Data id, where the release links them. */
  rules?: string[]
  enhancements?: string[]
  /** Its Stratagems, by VS Data id. */
  stratagems?: string[]
  dispositions?: string[]
  excludedUnits?: string[]
  warlords?: string[]
  requiredWarlords?: string[]
  group?: string
  allegianceLimits?: (RosterBounds & { allegiances: string[] })[]
  /** While the roster holds it, a unit holding every one of `keywords` takes only this Detachment's Enhancements. */
  exclusiveEnhancements?: { keywords: string[] }
}
export type AllegianceOffer = { choices: string[]; required?: true; detachment?: string; requires?: Record<string, string> }
export type Limit = { battleSize: string; perRoster: number; when?: When }
export type Bounds = { min: number; max: number }
type SizeBounds = Bounds & { size: number }
type SizeMaximum = { size: number; max: number }
type ModelCountBounds = Bounds & { bySize?: SizeBounds[] }
/** Scales a bound by each carrier model, or by every `models` models in the unit; absent means once per unit. */
export type Per = 'carrier' | { models: number }
export type OptionGroup = {
  options: { option: string; choices?: string[]; weight?: number }[]
  min?: number
  max: number
  carrier?: string
  per?: Per
  bySize?: SizeMaximum[]
}
/**
 * A core ability a datasheet gives its unit, or only its `models`, with the value it takes: the Feel No Pain roll, the
 * Scouts distance, a printed Lone Operative distance, the Deadly Demise mortal wounds and the Damaged wounds.
 */
export type CoreAbility = { models?: string[] } & (
  | { ability: 'deep-strike' | 'fights-first' | 'hover' | 'infiltrators' | 'leader' | 'stealth' | 'super-heavy-walker' | 'support' }
  | { ability: 'feel-no-pain'; threshold: number }
  | { ability: 'scouts'; inches: number }
  | { ability: 'lone-operative'; inches?: number }
  | { ability: 'deadly-demise'; mortalWounds: number | string }
  | { ability: 'damaged'; wounds: number }
)
export type UnitData = {
  faction: string
  /** Its datasheet's own unit abilities, by VS Data id, where the release links them. */
  abilities?: string[]
  /** The army rules its datasheet prints, by VS Data id, where the release links them (vs-data#359). */
  armyRules?: string[]
  keywords: string[]
  /** Those of `keywords` the datasheet prints as faction keywords. */
  factionKeywords?: string[]
  /** Keywords the unit holds where `when` holds, in place of those of its own `keywords` named in `replaces`. */
  conditionalKeywords?: { keywords: string[]; replaces?: string[]; when: When }[]
  sizes: number[]
  compositions?: Record<string, Bounds>[]
  modelGroups?: (ModelCountBounds & { models: string[] })[]
  optionGroups?: OptionGroup[]
  /** Each lists `uniform` options of different carriers that take one choice together, or none of them takes one. */
  uniformOptions?: string[][]
  perRoster?: number
  limits?: Limit[]
  legends?: true
  /** A Crucible copy, which matched-play lists leave out as they do Legends; a roster holds `CRUCIBLE_UNITS_PER_ROSTER` at most. */
  crucible?: true
  /** Whether the release's copy of the datasheet takes exactly the loadouts its source does; `false` where it leaves some out. */
  exact?: boolean
  enhancements?: false
  allegiances?: AllegianceOffer[]
  wargear?: Counts
  defaults?: Record<string, Counts>
  defaultModels?: Record<string, number>
  /** The datasheet's core abilities; `[]` where it prints none, and absent where VS Data could not read them. */
  coreAbilities?: CoreAbility[]
  /** Every wargear any of its models can carry with a weapon profile, in the order its datasheet prints them (v0.1.19). */
  weapons?: string[]
}
/** `keywords` are those the model has beyond its unit's, as when a squad's leader is a Character. */
/**
 * `warlord: false` keeps the model from the Warlord role unless a Detachment's or the faction's `warlords` grants it;
 * `warlord: 'required'` makes it the Warlord whenever it is in the army.
 */
export type ModelData = ModelCountBounds & { unit: string; wargear: Counts; keywords?: string[]; warlord?: false | 'required' }
export type OptionRequirement = { option: string; choices: string[] }
/**
 * Holds in a roster whose `faction`, the army the unit is taken in, is one of `factions`, or none of `excludedFactions`
 * (VS Data's `docs/roster-definitions.md`): an option it closes is not offered, takes nothing, and has no minimum.
 */
export type ArmyRequirement = { factions: string[] } | { excludedFactions: string[] }
export type Requirement = OptionRequirement | ArmyRequirement
export type OptionData = {
  unit: string
  carrier?: string
  choose: Bounds
  per?: Per
  bySize?: SizeBounds[]
  uniform?: true
  substitutes?: string[]
  replaces?: Counts
  choices: string[]
  caps?: { choices: string[]; max: number; per?: Per; bySize?: SizeMaximum[] }[]
  requires?: Requirement | Requirement[]
  /** The place on the model, or the role in the squad, every choice of the option fills, as Sponsons or Special weapons. */
  slotLabel?: string
}
/**
 * A piece of wargear, or a bundle of the wargear in `includes`; `rules` are the unit abilities a unit gains while it
 * carries it, its record's own and every ability naming it as the wargear it is the rule of.
 */
export type WargearData = {
  includes?: Counts
  rules?: string[]
  /** Its weapon profiles, in the order its datasheet prints its modes (v0.1.19). */
  profiles?: string[]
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
/**
 * Who may take an Enhancement, from its rule facts (VS Data's `docs/rule-facts.md`): a bearer matching one of `anyOf`
 * and none of `excludedKeywords`, carrying `requiredWargear`, a CHARACTER unless `nonCharacters`, not an EPIC HERO unless
 * `epicHeroes`, and not the Warlord when `notWarlord`.
 */
export type EnhancementData = {
  detachment: string
  type: 'model' | 'unit' | 'upgrade'
  perRoster?: number
  outsideLimit?: true
  /** The Detachment gives it to each unit its eligibility admits, which takes no other choice to hold it. */
  automatic?: true
  eligibility: {
    anyOf: { keywords?: string[]; factionKeywords?: string[]; unit?: { id: string } }[]
    excludedKeywords?: string[]
    requiredWargear?: string[]
    epicHeroes?: true
    nonCharacters?: true
    notWarlord?: true
  }
}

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
  detachment: DetachmentData
  enhancement: EnhancementData
  unit: UnitData
  model: ModelData
  'roster-option': OptionData
  wargear: WargearData
  allegiance: Record<string, never>
  'unit-profile': UnitProfileData
  'weapon-profile': WeaponProfileData
  attachment: AttachmentData
  'transport-profile': TransportProfileData
  'combat-patrol': CombatPatrolData
}
export type DefinitionKind = keyof DataOf
export type Definition<K extends DefinitionKind = DefinitionKind> = { id: string; name: string; data: DataOf[K] }

type OrUnresolved<T> = T | { unresolved: string }
/** A cost row; `mix` gives the count of each model, by model ID, of a row priced by the models it holds. */
export type PointsCost = { models: number; composition?: string; mix?: Readonly<Record<string, number>>; points: OrUnresolved<number> }
export type PointsUnit = {
  id: string
  name: string
  legends?: true
  tiers: { copies: { from: number; to?: number }; costs: PointsCost[] }[]
  /** `option`, a roster option of the unit, limits the price to the copies its selections add. */
  wargear?: { item: string; option?: string; points: OrUnresolved<number> }[]
}
export type PointsSnapshot = {
  id: string
  factions: {
    id: string
    detachments: { id: string; dp: OrUnresolved<number>; enhancements: { id: string; upgrade?: true; points: OrUnresolved<number> }[] }[]
    units: PointsUnit[]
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
