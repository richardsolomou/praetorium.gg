import type { EnemyEffect } from './enemyEffects'
import type { AttachmentClaim } from './attach'
import type { ChoiceExtraUse, ChoiceOverride, ChoicePick, ChoiceRestriction, ChoiceSelection, StatedAllowance } from './battleChoices'
import type { CombatFacts } from './combatReading'
import type { CombatTarget } from './combatRules'
import type { ReminderSuggestion } from './reminders'
import type { SplitsUnit } from './unitSplit'
import type { CpGainTerms, FrozenCpGain, FrozenEventCpGain } from './abilityCp'
import type { CoreAbility, WeaponProfileData } from './vsDataConstruction'
import { hasTextTokens, textKey, textTokensIn, withoutText } from './sourceText'

/** Facts about creating a new unit, never an estimate of how many will be created or survive. */
export type UnitGeneration = { unit: string; trigger: 'shooting' | 'kill'; shared: boolean }

/**
 * VS Data's reading of each rule record of a rules version, by record key (`ability:<id>`, `core-ability:<id>`,
 * `weapon-ability:<id>`), as `textFactsOfVsData` turns the record's effect blocks into the catalogue's `TextFacts`.
 */
export type VsRecordFacts = Readonly<Record<string, TextFacts>>

/**
 * What the roster rules read from a rules text, kept beside its token.
 *
 * The server and a reader's device both price and judge rosters, and neither holds a
 * source's words once they are published as tokens. What a rule does comes from the VS
 * Data record its text joins (`vsDataEffects`), never from its words. The facts travel
 * with the data, so both sides answer from the same facts.
 */
export type CharacteristicChange = {
  /** The Save only a shown reading sets (`statChanges`), as a datasheet prints it. */
  kind: 'movement' | 'toughness' | 'save' | 'wounds' | 'leadership' | 'objective-control'
  set?: number
  add?: number
  bearerOnly?: true
}

/**
 * The units a placement's reading reaches, as one of its tree's paths answers its questions: those with every `has`
 * keyword and none of the `lacks` ones.
 */
export type UnitKeywordPath = {
  has: string[]
  lacks: string[]
  /** Keywords every model of the unit has, and ones not every model has. */
  every?: string[]
  notEvery?: string[]
}

/** Where a shown change holds: on the rule's own unit, on the unit its model leads, or on the army's units it reaches. */
type ShownChangeScope = {
  /** The rule's own unit, the unit its model leads, or, from a Detachment rule, the army's units it reaches. */
  scope: 'own' | 'leading' | 'army'
  /** The rule's named option the change holds under, as its combat choices name it; none where it always holds. */
  option?: string
  /** Holds only while the rule's model leads a unit. */
  whileLeading?: true
  /** Only models with one of these keywords, or none of the excluded ones, take the change. */
  modelKeywords?: string[]
  excludedModelKeywords?: string[]
  bearerOnly?: true
  /** The units the change reaches, any one path of which a unit must answer; none where every unit does. */
  units?: UnitKeywordPath[]
}

/**
 * A change a rule makes to the weapons of the models it reaches, as the reading VS Data shows on a datasheet states it:
 * a weapon ability gained, a characteristic added to or set, or both, on the weapons of these profile types, only on
 * the weapon named, and only where the weapon has, or lacks, an ability.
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

/** A change a rule makes to a characteristic of the models it reaches, as the reading VS Data shows on a datasheet states it. */
export type StatChange = ShownChangeScope & {
  /** An invulnerable save is the one a line prints, which the sheet places as it places a granted save. */
  kind: CharacteristicChange['kind'] | 'invulnerable-save'
  add?: number
  set?: number
  /** A change the simulator makes from the rule's combat reading, as a Toughness the attack is rolled against. */
  inCombat?: true
}

/**
 * A Hit roll Fire Overwatch hits on by one rule: `when` words what the player confirms, `led` needs the rule's holder leading
 * a unit and `keywords` a unit matching one of them. `more` marks a rule with terms only its summary gives.
 */
export type OverwatchHit = { hitsOn: number; when?: string; led?: true; keywords?: string[]; more?: true }

export type TextFacts = {
  weaponGrants?: WeaponAbilityGrant[]
  reserveSelectors?: string[]
  reserveExemption?: true
  /** Set where VS Data's record holds a `reserves` block Praetorium cannot read, as one it leaves unresolved. */
  reserveUnread?: true
  references?: string[]
  attachment?: AttachmentClaim
  /** The units a Leader may join through this unit instead, by the name the text gives them. */
  substitutes?: string[]
  /**
   * The Army Faction a rule holds under alone, as Harbingers of Dread holds in a CHAOS KNIGHTS list: a datasheet's copy of
   * it reads nowhere else, as on a War Dog in a Titanicus Traitoris list.
   */
  armyFaction?: string
  /**
   * The Faction keyword an army rule gives units with one of `units` in place of their own, which makes them the army's
   * own units, as Cults of the Dark Gods makes a Chaos Space Marines list's KHORNE BERZERKERS HERETIC ASTARTES.
   */
  factionReplacement?: { units: string[]; keyword: string }
  /** The ability grants the text's words state, and those its normalised words state where they read differently. */
  abilityGrants?: AbilityGrantStatement
  normalizedAbilityGrants?: AbilityGrantStatement
  /** The abilities the text takes away, which go before any it grants, as a Deadly Demise D3 that becomes D6. */
  abilityRemovals?: { ability: string; recipient: 'bearer' | 'leader' | 'unit' }[]
  /** The keywords the text takes away, which go before any it grants, as an INFANTRY model made MOUNTED. */
  keywordRemovals?: { keyword: string; recipient: 'bearer' | 'leader' | 'unit' }[]
  /** The abilities the units the player picks as the battle begins gain, which no unit holds until picked. */
  pickedGrants?: PickedGrant[]
  /** A weapon ability the bearer's own unit gains, and one a leader hands the unit it leads. */
  ownWeaponGrant?: GrantedWeaponKeyword
  ledWeaponGrant?: GrantedWeaponKeyword
  invulnerableSave?: string
  /**
   * A save only models with these keywords always have, as a Detachment rule gives some of its models; a reader applies it
   * per model, as `limitedDefences` does a profile's `modelKeywords`, never to a whole unit some of whose models lack them.
   */
  invulnerableSaveFor?: { value: string; keywords: string[] }
  /** The characteristics a rule always changes on its own unit, or on its bearer alone, as a Relic Shield's extra wound. */
  characteristics?: CharacteristicChange[]
  /**
   * The weapon and characteristic changes the readings VS Data shows on a datasheet state, which a VS pick's datasheet
   * prints in place of the catalogue's profile modifiers: those always made and those made under one of the rule's
   * options, on the rule's own unit and, for a Detachment rule, on the army's units it reaches.
   */
  weaponChanges?: WeaponChange[]
  statChanges?: StatChange[]
  /** An enhancement that upgrades a weapon it names after "following weapon:". */
  linkedWeapon?: true
  /** The weapon an Enhancement gives its bearer, by VS Data's `givenWeapon`: its name and its one profile. */
  givenWeapon?: { weapon: string; profile: Omit<WeaponProfileData, 'unit' | 'wargear' | 'onlyAgainst' | 'gaps'> }
  /** What an Enhancement adds to one copy of a weapon its bearer has, by VS Data's `weaponUpgrade`. */
  weaponUpgrade?: { weapon: string; add: Partial<Record<NonNullable<WeaponChange['characteristic']>['kind'], number>> }
  reminder?: ReminderSuggestion
  /** The 1 CP the rule gains at a fixed moment of the battle, by VS Data's `cpGain`, which a fielded unit holding it freezes. */
  cpGain?: Omit<FrozenCpGain, 'ability'>
  /** The 1 CP the rule gains each time an event happens, by VS Data's `cpGain`, which a list whose Detachment has it freezes. */
  cpGainEvent?: Omit<FrozenEventCpGain, 'ability'>
  /**
   * Set where a roll, an event or a choice decides the rule's 1 CP, whether VS Data types it or leaves its `cpGain`
   * unresolved: a list holding the rule freezes it for its side to claim by name, with what VS Data types of it.
   */
  cpGainClaim?: true
  cpGainTerms?: CpGainTerms
  /** The units the text adds to its army, and the movement it allows. */
  unitGeneration?: UnitGeneration[]
  movementTools?: string[]
  /**
   * The movement VS Data's `movement` entries allow only units of their `recipientKeywords`, any one selector of which a
   * unit's keywords must match, as a Detachment's rule scopes it to some of the army.
   */
  scopedMovementTools?: { tool: string; recipients: string[] }[]
  /** The most VS Data's `movement` entries always add to the rule's own unit's charge rolls, as Sigismund's Heir's 1. */
  chargeBonus?: number
  /** The units a transport splits in two before the battle, and the abilities only one half keeps, by VS Data's `roster.splitsUnit`. */
  splitsUnit?: SplitsUnit
  /** What the text allows a unit's battle choices, as a second Order, and the options it offers by their plural, as Orders. */
  battleChoiceAllowances?: StatedAllowance[]
  offeredOptions?: string[]
  /**
   * The rules, by name, whose options the text gives a unit its own pick of beside its army's, as a Captain's Strategic
   * Acumen gives one of Combat Doctrines: to the rule's unit, with any unit its bearer leads, or to one friendly unit it
   * selects, as Master Tactician does. Today's readers show only those two; a pick for a Stratagem's target, units by
   * keyword or the army is carried for the readers to come.
   */
  choicePicks?: ChoicePick[]
  /**
   * How often, when and for how long the army picks the options the text offers, and where the text changes another
   * rule's: extra uses of its spent options, a selection in place of its own, or the only options some units can have.
   * Nothing reads them yet; a rule that records none limits nothing.
   */
  choiceSelection?: ChoiceSelection
  choiceExtraUses?: ChoiceExtraUse[]
  choiceOverrides?: ChoiceOverride[]
  choiceRestrictions?: ChoiceRestriction[]
  /** Wargear the text says the unit has rather than one of its models, as a Plasmacyte, which marks out no model as its bearer. */
  unitHeldWargear?: string[]
  /** Set where VS Data's `restores` brings destroyed models back, which happens outside attacks. */
  modelReturns?: true
  /**
   * Set where VS Data's `coreStratagems` changes how the rule's unit uses Fire Overwatch or Heroic Intervention, or which
   * enemy can be targeted with them.
   */
  coreStratagemChanges?: true
  /**
   * Set where VS Data's `orders`, `resources` or `statuses` says the rule issues Orders, gains or spends an army resource,
   * or gives a status, none of which changes an attack by itself: the rule that names the Order or status does.
   */
  armyState?: true
  /**
   * What the rule does to enemy units outside attacks, by VS Data's `enemyChanges` and its `movement` entries on enemy
   * units that Fall Back: their moves, rolls, tests, Leadership, Objective Control or detection range.
   */
  enemyEffects?: EnemyEffect[]
  /**
   * Set where VS Data gives the rule's unit attacks out of its turn (`extraAttacks`), or changes who can be targeted
   * (`targeting`, an enemy unit's detection range): a fight can turn on either, and the simulator calculates neither, so
   * the rule stays listed. It is in neither of the sets `actsOutsideCombat` reads for that reason.
   */
  uncalculated?: true
  /** The unmodified Hit rolls the rule has its unit's Fire Overwatch attacks hit on, in place of Snap Shooting's 6. */
  overwatchHits?: OverwatchHit[]
  /** Null where the words take no part in combat. */
  combat?: CombatFacts | null
  /**
   * Set where VS Data itself states the rule takes no part in combat (its `combat: null`), which a missing combat block,
   * also read as `combat: null` above, does not: only this lets the simulator leave the rule out as acting outside a fight.
   */
  noCombat?: true
  /**
   * The blocks beside `noCombat` that can still act in a fight, as a Detachment rule's grants of Fights First, an
   * invulnerable save, or a Stratagem's destroyed models that fight, of any shape. They keep the rule listed rather than
   * left out (`actsOutsideCombat`).
   */
  fightBlocks?: ('grants' | 'invulnerableSave' | 'extraAttacks')[]
  /** Set where VS Data states an effect Praetorium cannot read, an unresolved block or a field it does not know. */
  unreadEffects?: true
  /**
   * Set where VS Data states no combat block but types a move, a Battle-shock test, a heal or a change to enemy units or core
   * Stratagems: the simulator doesn't calculate the rule, but its record is no gap.
   */
  statesElsewhere?: true
  /**
   * The units a Stratagem without a combat block is for, by its typed target, where all it does is done by or to the unit it
   * targets: the simulator offers it to no other.
   */
  stratagemTarget?: CombatTarget
}

export type WeaponAbilityGrant = { keyword: string; recipients: string; exclusions?: string; profileTypes: string[] }
export type GrantedWeaponKeyword = { keyword: string; profileTypes: string[] }

/** One ability a text grants, as written: the context it holds in decides whether it applies. */
export type WrittenAbilityGrant =
  | {
      written: string
      recipient: 'bearer' | 'leader' | 'unit'
      /** A deployment ability the text names outright, which applies even where the unit links no such rule. */
      explicit?: true
      /** Applies only while the model is attached. */
      attached?: true
      /** Applies only when the counterpart unit answers to this description. */
      target?: string
      /** Applies only when the unit links the named ability, or may use unlinked deployment abilities. */
      linked?: true
      /** The attacks the ability is limited to, as "against Psychic Attacks". */
      condition?: string
      /** Applies only under a further condition the rule's summary alone states, as a distance. */
      conditional?: true
      /** Applies only while the player has picked this option of the rule, as its combat choices name it. */
      option?: string
      /** The keywords of the units it reaches, as a Detachment rule names them. */
      recipients?: string[]
      /** A keyword the rule grants, as Markerlight, rather than an ability; VS Data's effect blocks tell the two apart. */
      keyword?: true
      /** The granted ability's VS Data record ID, where VS Data links the grant to one record. */
      record?: string
      /** The VS Data record whose summary states the ability, where it has no record of its own: for its text alone. */
      statedIn?: string
      /** The core ability granted, with its value, where VS Data types it, as Feel No Pain 4+'s roll. */
      core?: CoreAbility
    }
  | {
      name: string
      recipient: 'models'
      models: string
      /** Applies only while the model is attached. */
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
export type AbilityGrantStatement = { matched: boolean; grants: WrittenAbilityGrant[] }

/** Whether a grant reaches its holder's own unit always, with no leader, attachment, target, condition or option to it. */
export const grantedOutright = (grant: WrittenAbilityGrant): grant is Extract<WrittenAbilityGrant, { written: string }> =>
  'written' in grant &&
  grant.recipient !== 'leader' &&
  !grant.attached &&
  !grant.target &&
  !grant.linked &&
  !grant.condition &&
  !grant.conditional &&
  !grant.option &&
  !grant.recipients

/**
 * An ability a rule gives up to `count` units the player picks as the battle begins, each matching one of `recipients`
 * (any unit where it names none), within `withinInches` of the bearer where the rule says so; `limited` where the rule
 * limits the units further in a way only its text gives.
 */
export type PickedGrant = {
  ability: string
  recipients: string[]
  count?: number
  withinInches?: number
  limited?: true
  /** The core ability given, where VS Data types it, as Deep Strike. */
  core?: CoreAbility
}

/** Lookup by `textKey`; a server may read facts only when asked. */
export type TextFactsByKey = Pick<ReadonlyMap<string, TextFacts>, 'get'>

/**
 * Where the facts of the rule or profile with BSData id `holder` are recorded by that id alone, whatever text it prints:
 * those of the VS Data record the id joins. A catalogue can be read without its rules texts only through these.
 */
export const holderFactsKey = (holder: string) => `@${holder}`

/**
 * Where a rule or profile's facts by its id are recorded for the datasheet `sheet` alone: only where the datasheets
 * holding it are different records, as one Damaged profile id several Land Raiders share, each its own unit's record.
 */
export const sheetHolderFactsKey = (sheet: string, holder: string) => `@${sheet}/${holder}`

/**
 * A text's own words, where it has them, and the facts recorded for each token it carries: those recorded for the rule or
 * profile `holder` by its id in their place, where there are any.
 */
export function statedIn(text: string, facts: TextFactsByKey | undefined, holder?: string) {
  const held = holder === undefined ? undefined : facts?.get(holderFactsKey(holder))
  if (held) return { words: '', recorded: [held] }
  if (!hasTextTokens(text)) return { words: text, recorded: [] }
  return { words: withoutText(text), recorded: textTokensIn(text).flatMap((token) => facts?.get(textKey(token)) ?? []) }
}

/**
 * Where a text's facts are recorded: a lone token's under its key, and a text of several parts, such as a stratagem's
 * sections, under the keys of all its tokens, so the key never carries words printed between them.
 */
export function factsKey(text: string) {
  const tokens = textTokensIn(text)
  return tokens.length === 1 && withoutText(text) === '' ? textKey(tokens[0]!) : `+${tokens.map(textKey).join('+')}`
}

/**
 * Where a text's facts are recorded for the one rule or profile holding it, by its id: only where the rules or profiles
 * holding the same words are records that read differently, as two datasheets printing alike for different rules.
 */
export const heldFactsKey = (key: string, holder: string) => `${key}@${holder}`

/**
 * What one text says: the facts recorded for the rule or profile `holder` by its id where there are any, and otherwise
 * read from its words or, where it holds tokens, from the facts recorded for it, for `holder` alone where its holders
 * read differently. Unrecorded, it says nothing.
 */
export function readText<T>(
  text: string,
  facts: TextFactsByKey | undefined,
  read: (words: string) => T,
  recorded: (facts: TextFacts) => T,
  holder?: string,
): T {
  const held = holder === undefined ? undefined : facts?.get(holderFactsKey(holder))
  if (held) return recorded(held)
  if (!hasTextTokens(text)) return read(text)
  const key = factsKey(text)
  return recorded((holder === undefined ? undefined : facts?.get(heldFactsKey(key, holder))) ?? facts?.get(key) ?? {})
}
