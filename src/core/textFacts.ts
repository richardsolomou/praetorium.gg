import type { ScoutsTransport } from './scoutsTransport'
import type { EnemyEffect } from './enemyEffects'
import type { AttachmentClaim } from './attach'
import type { ChoiceExtraUse, ChoiceOverride, ChoicePick, ChoiceRestriction, ChoiceSelection, StatedAllowance } from './battleChoices'
import type { CombatFacts } from './combatReading'
import type { SnapShootingProfile } from './combat'
import type { CombatStratagem, CombatTarget } from './combatRules'
import type { ReserveSelection } from './battleReserveSelection'
import type { ReminderSuggestion, ReminderTiming } from './reminders'
import type { SplitsUnit } from './unitSplit'
import type { CpGainTerms, FrozenCpGain, FrozenEventCpGain, FrozenExemptCpGain } from './abilityCp'
import type { CoreAbility, WeaponProfileData } from './vsDataConstruction'
import type { StratagemRuleTerms } from './battleStratagems'
import type { MenuOption } from './choiceOption'

/** `successfulRequired` where the roll must also hit, which a hit modifier can stop. */
export type ConversionFacts = { beyondInches: number; criticalHit: number; successfulRequired: boolean }

/** Never an estimate of how many will be created or survive. */
export type UnitGeneration = { unit: string; trigger: 'shooting' | 'kill'; shared: boolean }

export type RemovedCoreAbility = CoreAbility | { ability: 'deadly-demise' | 'feel-no-pain' | 'scouts' }
export type AbilityRemoval = { ability: string; core?: RemovedCoreAbility; recipient: 'bearer' | 'leader' | 'unit' }

/**
 * By record key (`ability:<id>`, `core-ability:<id>`, `weapon-ability:<id>`), as `textFactsOfVsData` reads each record's
 * effect blocks.
 */
export type VsRecordFacts = Readonly<Record<string, TextFacts>>

/**
 * A rule's effects come from the VS Data record its text joins (`vsDataEffects`), never from its words, and travel with the
 * data so the server and a reader's device judge a roster from the same facts.
 */
export type CharacteristicChange = {
  /** The Save only a shown reading sets (`statChanges`), as a datasheet prints it. */
  kind: 'movement' | 'toughness' | 'save' | 'wounds' | 'leadership' | 'objective-control'
  set?: number
  add?: number
  bearerOnly?: true
}

/** One path through a placement's reading: units with every `has` keyword and none of the `lacks` ones. */
export type UnitKeywordPath = {
  has: string[]
  lacks: string[]
  /** Keywords every model of the unit has, and ones not every model has. */
  every?: string[]
  notEvery?: string[]
}

type ShownChangeScope = {
  /** The rule's own unit, the unit its model leads, or, from a Detachment rule, the army's units it reaches. */
  scope: 'own' | 'leading' | 'army'
  /** Named as the rule's combat choices name it; none where the change always holds. */
  option?: string
  whileLeading?: true
  /** Only models with one of these keywords, or none of the excluded ones, take the change. */
  modelKeywords?: string[]
  excludedModelKeywords?: string[]
  bearerOnly?: true
  /** A unit must answer any one path; none where every unit does. */
  units?: UnitKeywordPath[]
}

/**
 * As VS Data's datasheet reading states it: an ability gained or a characteristic changed, limited to these profile types,
 * the weapon named, and weapons that have or lack an ability.
 */
export type WeaponChange = ShownChangeScope & {
  profileTypes: string[]
  keyword?: string
  characteristic?: {
    kind: 'range' | 'attacks' | 'ballistic-skill' | 'weapon-skill' | 'strength' | 'armour-penetration' | 'damage'
    add?: number
    set?: number
  }
  weapon?: string
  weaponHas?: string
  weaponLacks?: string
}

export type StatChange = ShownChangeScope & {
  /** An invulnerable save is the one a line prints, which the sheet places as it places a granted save. */
  kind: CharacteristicChange['kind'] | 'invulnerable-save'
  add?: number
  set?: number
  /** The simulator makes this change from the rule's combat reading, so a sheet built for combat leaves it out. */
  inCombat?: true
}

/**
 * `when` words what the player confirms, `led` needs the rule's holder leading a unit, `keywords` a unit matching one of
 * them, and `more` marks terms only the summary gives.
 */
export type OverwatchHit = { hitsOn: number; when?: string; led?: true; keywords?: string[]; more?: true }

/** The rule's own unit, or those of the army `keywords` match, any of them without it. */
type UnitReach = { to: 'unit' | 'friendly'; keywords?: string[] }

export type TextFacts = {
  /** The option its holder must choose for an alert to apply. */
  alertOption?: MenuOption
  requiresOption?: MenuOption
  /** Another record's alert reads the logged choice of this menu. */
  recordsUnitOption?: true
  /** Linked unit menus whose status this ability can renew outside a fixed window. */
  reopensUnitOptions?: string[]
  weaponGrants?: WeaponAbilityGrant[]
  reserveSelectors?: string[]
  reserveExemption?: true
  /** Keywords the core rule excludes when declaring starting Strategic Reserves. */
  startingReserveExclusions?: string[]
  scoutsTransport?: ScoutsTransport
  /** Units the rule puts into reserves during the battle, and when; a Stratagem does as it is used. */
  departure?: UnitReach & { timings: ReminderTiming[]; samePhase?: true; fromRound?: number | null }
  /** Units the rule lets arrive from reserves, from a battle round or, with `timings`, outside their player's own Movement phase. */
  arrival?: UnitReach & { fromRound?: number; timings?: ReminderTiming[]; conditional?: true }
  reserveTargets?: CombatTarget[]
  reserveSelection?: ReserveSelection
  /** Set where VS Data's record holds a `reserves` block Praetorium cannot read, as one it leaves unresolved. */
  reserveUnread?: true
  references?: string[]
  /** The ability record that already represents this part of the rule. */
  partOf?: string
  attachment?: AttachmentClaim
  /** Named as the text gives them. */
  substitutes?: string[]
  /**
   * The one Army Faction the rule holds under, as Harbingers of Dread in a CHAOS KNIGHTS list: a copy on a datasheet reads
   * nowhere else.
   */
  armyFaction?: string
  /**
   * The Faction keyword units with one of `units` take in place of their own, making them the army's own, as Cults of the
   * Dark Gods makes KHORNE BERZERKERS HERETIC ASTARTES.
   */
  factionReplacement?: { units: string[]; keyword: string }
  /** A Conversion variant's: critical hits on an unmodified `criticalHit`+ against a target more than `beyondInches` away. */
  conversion?: ConversionFacts
  abilityGrants?: AbilityGrantStatement
  normalizedAbilityGrants?: AbilityGrantStatement
  /** Applied before any the text grants, as a Deadly Demise D3 that becomes D6. */
  abilityRemovals?: AbilityRemoval[]
  /** Applied before any the text grants, as an INFANTRY model made MOUNTED. */
  keywordRemovals?: { keyword: string; recipient: 'bearer' | 'leader' | 'unit' }[]
  /** No unit holds these until the player picks it as the battle begins. */
  pickedGrants?: PickedGrant[]
  /** For the bearer's own unit, and for the unit a leader leads. */
  ownWeaponGrant?: GrantedWeaponKeyword
  ledWeaponGrant?: GrantedWeaponKeyword
  invulnerableSave?: string
  /**
   * Applied per model, as `limitedDefences` does a profile's `modelKeywords`, never to a whole unit some of whose models
   * lack the keywords.
   */
  invulnerableSaveFor?: { value: string; keywords: string[] }
  /** Only those always made, on the rule's own unit or on its bearer alone, as a Relic Shield's extra wound. */
  characteristics?: CharacteristicChange[]
  /**
   * As VS Data's datasheet readings state them, always made or under one of the rule's options; a VS pick's datasheet
   * prints these in place of the catalogue's profile modifiers.
   */
  weaponChanges?: WeaponChange[]
  statChanges?: StatChange[]
  /** An enhancement that upgrades a weapon it names after "following weapon:". */
  linkedWeapon?: true
  /** By VS Data's `givenWeapon`: its name and its one profile. */
  givenWeapon?: { weapon: string; profile: Omit<WeaponProfileData, 'unit' | 'wargear' | 'onlyAgainst' | 'gaps'> }
  /** By VS Data's `weaponUpgrade`, applied to one copy of a weapon the bearer has. */
  weaponUpgrade?: {
    weapon: string
    wargear?: string[]
    add: Partial<Record<NonNullable<WeaponChange['characteristic']>['kind'], number>>
  }
  /** Shared Damaged rule's modifier. The datasheet slot supplies the wound limit. */
  damagedHitModifier?: number
  reminder?: ReminderSuggestion
  /** At a fixed moment, by VS Data's `cpGain`, which a fielded unit holding it freezes. */
  cpGain?: Omit<FrozenCpGain, 'ability'>
  /** Each time an event happens, by VS Data's `cpGain`, which a list whose Detachment has it freezes. */
  cpGainEvent?: Omit<FrozenEventCpGain, 'ability'>
  /**
   * A roll, an event or a choice decides the rule's 1 CP, typed or left unresolved by VS Data, so a list holding the rule
   * freezes it for its side to claim by name.
   */
  cpGainClaim?: true
  cpGainTerms?: CpGainTerms
  cpGainExempt?: Pick<FrozenExemptCpGain, 'cpInstead'>
  /**
   * By VS Data's `embarking`: its models can ride where another unit can, or as other models within the named transports.
   */
  embarking?:
    | { with: 'attached-unit'; space?: number }
    | { with: 'own-unit'; models: string[]; modelIds?: string[]; space?: number }
    | { as: string[]; within: string[]; space?: number }
  unitGeneration?: UnitGeneration[]
  movementTools?: string[]
  /**
   * By VS Data's `movement` entries, for units matching any one of their `recipientKeywords`, as a Detachment's rule scopes
   * it to some of the army.
   */
  scopedMovementTools?: { tool: string; recipients: string[] }[]
  /** The most VS Data's `movement` entries always add to the rule's own unit's charge rolls. */
  chargeBonus?: number
  /** By VS Data's `roster.splitsUnit`, with the abilities only one half keeps. */
  splitsUnit?: SplitsUnit
  /** As a second Order, with the options offered by their plural, as Orders. */
  battleChoiceAllowances?: StatedAllowance[]
  offeredOptions?: string[]
  /**
   * Picks of another rule's options beside the army's, for the rule's unit or one friendly unit it selects (Strategic
   * Acumen, Master Tactician); a pick for a Stratagem's target, units by keyword or the army is carried though no reader
   * shows it.
   */
  choicePicks?: ChoicePick[]
  /**
   * How often, when and for how long the army picks the options, and changes to another rule's picks; a rule that records
   * none limits nothing.
   */
  choiceSelection?: ChoiceSelection
  choiceExtraUses?: ChoiceExtraUse[]
  choiceOverrides?: ChoiceOverride[]
  choiceRestrictions?: ChoiceRestriction[]
  /** By VS Data's `restores`, which brings destroyed models back outside attacks. */
  modelReturns?: true
  /**
   * VS Data's `coreStratagems` changes how the rule's unit uses Fire Overwatch or Heroic Intervention, or which enemy they
   * can target.
   */
  coreStratagemChanges?: true
  coreStratagemUses?: StratagemRuleTerms[]
  /**
   * The rule issues Orders, moves an army resource or gives a status, none of which changes an attack by itself: the rule
   * that names the Order or status does.
   */
  armyState?: true
  /** By VS Data's `enemyChanges` and its `movement` entries on enemy units that Fall Back. */
  enemyEffects?: EnemyEffect[]
  /**
   * Attacks out of turn (`extraAttacks`) or changed targeting can decide a fight and the simulator calculates neither, so
   * the rule stays listed and out of both sets `actsOutsideCombat` reads.
   */
  uncalculated?: true
  /** The unmodified Hit rolls, in place of Snap Shooting's 6. */
  overwatchHits?: OverwatchHit[]
  /** Null where the words take no part in combat. */
  combat?: CombatFacts | null
  /**
   * VS Data itself states the rule takes no part in combat; only this, not the `combat: null` a missing block also reads
   * as, lets the simulator leave the rule out.
   */
  noCombat?: true
  /**
   * Blocks beside `noCombat` that can still act in a fight, as a grant of Fights First, which keep the rule listed
   * (`actsOutsideCombat`).
   */
  fightBlocks?: ('grants' | 'invulnerableSave' | 'extraAttacks')[]
  /** An unresolved block or a field Praetorium does not know. */
  unreadEffects?: true
  /**
   * VS Data states no combat block but types a move, Battle-shock test, heal or other change, so the rule isn't calculated
   * but its record is no gap.
   */
  statesElsewhere?: true
  /** For a Stratagem with no combat block, all of which acts by or on its target: the simulator offers it to no other unit. */
  stratagemTarget?: CombatTarget
  /** The core rule invoked by a shooting reaction. Null means this reading cannot simulate it. */
  snapShootingRule?: 'core-rule:snap-shooting' | null
  snapShootingProfile?: SnapShootingProfile
  stratagemCombat?: Omit<CombatStratagem, 'limit'>
}

export type WeaponAbilityGrant = { keyword: string; recipients: string; exclusions?: string; profileTypes: string[] }
export type GrantedWeaponKeyword = { keyword: string; profileTypes: string[] }
export type AbilityGrantAgainst = 'psychic-attacks' | 'mortal-wounds'

/** As written: the context it holds in decides whether it applies. */
export type WrittenAbilityGrant = (
  | {
      written: string
      recipient: 'bearer' | 'leader' | 'unit'
      /** Named outright, so it applies even where the unit links no such rule. */
      explicit?: true
      attached?: true
      /** Applies only when the counterpart unit answers to this description. */
      target?: string
      /** Applies only when the unit links the named ability, or may use unlinked deployment abilities. */
      linked?: true
      /** Limits the ability to some attacks, as "against Psychic Attacks". */
      condition?: string
      /** A further condition only the rule's summary states, as a distance. */
      conditional?: true
      /** Applies only while the player has picked this option, as the rule's combat choices name it. */
      option?: string
      /** Unit keywords, as a Detachment rule names them. */
      recipients?: string[]
      /** A keyword rather than an ability, as Markerlight; VS Data's effect blocks tell the two apart. */
      keyword?: true
      /** Set where VS Data links the grant to one record. */
      record?: string
      /** The record whose summary states an ability with no record of its own: for its text alone. */
      statedIn?: string
      /** With its value, where VS Data types it, as Feel No Pain 4+'s roll. */
      core?: CoreAbility
    }
  | {
      name: string
      recipient: 'models'
      models: string
      attached?: true
      /** Applies only when the counterpart unit answers to this description. */
      target?: string
      condition?: string
      conditional?: true
      option?: string
      recipients?: string[]
      record?: string
      statedIn?: string
      core?: CoreAbility
    }
) & {
  /** The typed damage sources the granted ability applies against. */
  against?: AbilityGrantAgainst[]
  /** Stable within the granting rule, for a grant with no record or core identity. */
  localId?: string
  /** The menu that explicitly owns the local choice ID, when the grant identifies a choice. */
  optionRule?: string
  /** Unit IDs that can meet the attachment counterpart requirement. */
  counterpartUnits?: string[]
}
export type AbilityGrantStatement = { matched: boolean; grants: WrittenAbilityGrant[] }

/** True with no leader, attachment, target, condition or option to it. */
export const grantedOutright = (grant: WrittenAbilityGrant): grant is Extract<WrittenAbilityGrant, { written: string }> =>
  'written' in grant &&
  grant.recipient !== 'leader' &&
  !grant.attached &&
  !grant.target &&
  !grant.counterpartUnits &&
  !grant.linked &&
  !grant.condition &&
  !grant.conditional &&
  !grant.option &&
  !grant.recipients

/**
 * For up to `count` units the player picks as the battle begins, each matching one of `recipients` (any where it names
 * none); `limited` where only the rule's text gives a further limit.
 */
export type PickedGrant = {
  ability: string
  recipients: string[]
  count?: number
  withinInches?: number
  limited?: true
  /** Set where VS Data types it, as Deep Strike. */
  core?: CoreAbility
}
