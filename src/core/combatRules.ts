import { sameChoiceOption, type ChoiceOption, type MenuOption } from './choiceOption'
import { type ChoiceRule, combatChoiceRule, exactChoiceName, sameChoiceRule } from './choiceRule'
import { choiceAllowance, type BattleChoiceAllowance } from './choiceAllowances'
import { splitWeaponKeywords } from './ruleReference'
import { uniqueBy } from './collections'
import { plainQuotes } from './text'
import type { Datasheet, DatasheetCharacteristicKind } from './datasheet'
import {
  COMBAT_PHASES,
  diceExpression,
  printedArmourPenetration,
  rerollRank,
  type CombatInput,
  type CombatTargetGroup,
  type CombatOptions,
  type CombatWeapon,
  type CombatWeaponDefence,
  type CombatPhase,
  type DiceExpression,
} from './combat'
import {
  ACTIVATED_CONDITION,
  battleOptionLabel,
  choiceConditions,
  combatTextKey,
  combatWeaponNameKey as weaponKey,
  type CombatChoiceCondition,
} from './combatRuleText'
import { publishedFacts } from './sourceText'
import { datasheetCharacteristicKind, weaponPhase } from './datasheetStructure'
import { carriedCount, carrierCarries, carriesNeeded, type CombatCarrier } from './combatLoadout'
import {
  combatKeyword,
  combatKeywordApplies,
  combatKeywordKind,
  combatKeywordPhraseMatches,
  weaponKeywordOccurrences,
  withWeaponKeywordOccurrences,
} from './combatKeywords'
import type { StratagemLimit } from './battleStratagems'

export type CombatStratagem = {
  limit?: StratagemLimit
  target?: 'friendly' | 'enemy'
  targetIncomplete?: true
  /** Every unrecorded target condition only limits selection at the trigger. */
  targetSelectionOnly?: true
  duration?: 'phase' | 'turn'
}

export type CombatRule = {
  id: string
  name: string
  source: string
  description: string
  phases?: CombatPhase[]
  scope: 'unit' | 'attached' | 'nearby' | 'stratagem' | 'detachment'
  included?: boolean
  appliedDefences?: DatasheetCharacteristicKind[]
  /** Other names the catalogue credits this rule's projected modifiers to, as a detachment's own name or one of its enhancements. */
  appliedAs?: string[]
  /**
   * One of the unit's own abilities, which a leader's leading ability stays once its scope is `attached`; without it, a rule of scope
   * `unit` is the unit's own.
   */
  own?: true
  models?: number
  keywords?: readonly string[]
  /** Those only some of the unit's models have, which `keywords` also lists. */
  partialKeywords?: readonly string[]
  /**
   * The VS Data wargear each line of the unit's models carries, an ID once for each copy one model holds; a choice that needs some
   * (`CombatRuleChoice.carries`) holds only where one line carries it all, and stays the player's where this is unknown.
   */
  carried?: readonly (readonly string[])[]
  /** What the rule's words decide for this placement, recorded where a token stands for them. */
  reading?: CombatReading
  /** The ability profile of the wargear whose holders the rule's bearer-only effects reach. */
  heldBy?: string
  /** The VS Data rule whose summary a rule without words of its own shows, as a Detachment's aura no card prints. */
  vsDataId?: string
  /** Timing and target side of this Stratagem's VS Data record. */
  stratagem?: CombatStratagem
  /**
   * The VS Data record an ability's summary shows; display alone, so unlike `vsDataId` no key of combat (`combatRuleKey`, `activeKey`)
   * reads it.
   */
  summaryVsDataId?: string
  /** The core ability the rule is, by VS Data ID, as `stealth`; no key of combat, and missing from a battle frozen before it. */
  coreAbility?: string
  /** The pick that brings the ability. Army-wide rules have no one owner. */
  ownerPick?: number
  sharedByMember?: true
  /** This projection knows the rule can affect its bearer separately. Older freezes keep their original precedence. */
  ownBearer?: true
  /** The unit's own option menu record, when its combat key uses a different ID. */
  choiceRuleRecord?: string
  /** Menus this rule's named activations can reach, from its typed picks. */
  choiceTargets?: ChoiceRule[]
  recordsUnitOption?: true
  requiresOption?: MenuOption
  /** The number and companion option the unit's own rules allow for this menu. */
  choiceAllowance?: ReturnType<typeof choiceAllowance>
  /** A player's own ability (`customAbilityRules`), by its writer and place, which no namesake stands for. */
  customAbility?: string
  /**
   * VS Data has no reading of what the rule does yet, so an answer says the record is missing rather than that the simulator cannot model
   * it; a combat block VS Data holds back is recorded, so it is no such gap.
   */
  unrecorded?: true
  /**
   * The other units that bring the rule, set only in a battle's frozen projection (`src/shared/frozenCombat.ts`), which drops the rule
   * once none of them stands.
   */
  sourcePicks?: number[]
  /** The options the battle recorded for the unit, which the simulator starts on (`withBattlePicks`). */
  battlePick?: BattlePick
  /** The existing switch starts on because this unit recorded its prerequisite. */
  battleDefault?: 1
}
/** Named options of one rule a unit has together, with what they give it. */
export type BattlePick = { options: string[]; selections?: ChoiceOption[]; effects: CombatRuleEffect[] }
/** The choice standing for its `battlePick`, beside 0 for off and its own choices from 1; no link or saved matchup holds it. */
export const BATTLE_PICK = -1

/**
 * The choices and roles recorded for one placement. Stored readings can carry alternate choices in `legacy`.
 */
export type CombatReading = {
  compiled: { choices: CombatRuleChoice[]; defaultChoice: number } | null
  /** With the weapon abilities that change no roll, recorded only where it differs, for a datasheet. */
  shown?: { choices: CombatRuleChoice[]; defaultChoice: number } | null
  legacy: CombatRuleChoice[]
  legacyDefault: number
  roles: CombatRuleEffect['role'][]
  /** How many of the choices a player applies together, as two Blessings of Khorne; else one. */
  picks?: number
  /** Summary Markdown by the option as its choices print it. */
  optionSummaries?: Record<string, string>
}
/** A datasheet keeps track of these though they may change no attack. */
const namesOptions = (choices: readonly CombatRuleChoice[]) => new Set(choices.flatMap((choice) => choice.option ?? [])).size > 1

/** A rule's place in a roster, which its words are judged within. */
export type CombatRuleJudge = {
  /** The unit's own datasheet ability, another unit's ability, a stratagem or detachment rule, or its faction's army rule. */
  origin: 'own' | 'support' | 'listed' | 'army'
  /** Whether this unit is led by an attached unit, or, for another unit's ability, whether that unit is attached. */
  attached?: boolean
  keywords: readonly string[]
  /** Those of the unit and the units attached to it, which a stratagem's target names. */
  unitKeywords: readonly string[]
  /**
   * Those of each unit that could be a stratagem's source; `pick` marks each other unit where a freeze needs `CombatRule['sourcePicks']`.
   */
  supportKeywords: readonly { keywords: readonly string[]; pick?: number }[]
  /**
   * The keywords of the datasheet printing an army rule, which alone decide what its target leaves out, as For the Greater Good leaves
   * out Aun'Shi's datasheet but not a Strike Team he leads.
   */
  printedOn?: readonly string[]
}
export type CombatRuleEffect = {
  role: 'attacker' | 'defender'
  phases: CombatPhase[]
  /** Null for an explicitly unresolved endpoint. Older readings can omit duration. */
  lasts?: 'phase' | 'turn' | 'attacks' | 'next-command-phase' | 'next-own-command-phase' | 'next-own-turn' | 'battle' | 'attack' | null
  /** The typed Stratagem effect applies to every attacker while its other terms hold. */
  allAttackers?: true
  keyword?: string
  /** A weapon ability the attacks lose; with `keyword`, the one replaces the other. */
  lostKeyword?: string
  /** A set value applies first, then `multiply`, then `divide` rounding up, then `add`; only Attacks and Damage take dice. */
  characteristic?: {
    kind: DatasheetCharacteristicKind
    nonCumulative?: boolean
    add?: number | DiceExpression
    set?: number | DiceExpression
    multiply?: number
    divide?: number
    /** `add` applies once for every `models` models in the attacking unit; `withMemberAttacks` scales it and drops this. */
    per?: { models: number; in: ('unit' | 'embarked')[] }
    /** An `add` scaled to the unit's size, which no printed value holds, so it applies beside a change the catalogue prints. */
    unitScaled?: true
  }
  weapon?: string
  /** By name. */
  excludedWeapons?: string[]
  /** A model-restricted effect narrowed to a displayed profile name by withModelAttacks. */
  weaponProfileOnly?: true
  requiresWeaponKeyword?: string
  /** The effect applies only to weapons without this ability. */
  lacksWeaponKeyword?: string
  targetKeywords?: string[]
  excludedTargetKeywords?: string[]
  /** On a defender's effect: it holds only against attacks by models matching one of these. */
  attackerKeywords?: string[]
  condition?: 'stronger' | 'not-stronger' | 'double-strength' | 'critical-wound'
  ignoreHitModifiers?: boolean
  ignoreWoundModifiers?: boolean
  ignoreSkillModifiers?: boolean
  criticalHit?: number
  criticalHitRequiresSuccess?: boolean
  criticalWound?: number
  criticalWoundRequiresSuccess?: boolean
  allHitsCritical?: boolean
  /** Spends the phase's one change of a failed roll to an unmodified 6. */
  unmodifiedSix?: 'hit' | 'wound'
  /** Only models matching one of these, keywords or a model's name, attack with the effect or are defended by it. */
  modelKeywords?: string[]
  /** Models with any of these keywords attack without the effect. */
  excludedModelKeywords?: string[]
  /**
   * Only models carrying this many of each piece of wargear, by VS Data ID, attack with the effect or are defended by it
   * (`CombatRuleChoice.carries`).
   */
  carries?: Record<string, number>
  invulnerable?: number
  save?: number
  /** Re-rolls the defender's saving throws: those of 1, or every failed one. */
  saveReroll?: 'ones' | 'failed'
  /** Never past `best`. */
  improveSave?: { by: number; best: number }
  toughness?: number
  /** Added to the Wounds characteristic of the models the effect reaches. */
  wounds?: number
  /** Wounds the models' printed characteristic already counts, added only where a set Wounds replaces that characteristic. */
  printedWounds?: number
  targetToughness?: number
  targetSaveModifier?: number
  damageDivisor?: number
  options?: Partial<
    Pick<
      CombatOptions,
      | 'hitModifier'
      | 'woundModifier'
      | 'hitReroll'
      | 'woundReroll'
      | 'cover'
      | 'singleRerolls'
      | 'snapShooting'
      | 'snapShootingRange'
      | 'targetableWithin'
    >
  >
  feelNoPain?: number
  psychicFeelNoPain?: number
  mortalFeelNoPain?: number
  /**
   * `sacrifice` is how many of the attacker's own models the ability destroys before it attacks; rolls repeat for each attacking model,
   * or once per point of its highest Toughness.
   */
  mortalWounds?: NonNullable<CombatInput['mortalWounds']>[number] & {
    perModel?: boolean
    /** With `perModel`, how many models roll where not every one does. */
    bearers?: number
    perToughness?: boolean
    sacrifice?: number
    /** On a defender's effect: the unit whose attacks destroyed the rule's model suffers them (`combatRetaliations`). */
    onDestroyer?: true
  }
  /** On a defender's effect: a destroyed model stays to attack, on this D6 result where the rule needs one (`combatRetaliations`). */
  afterDestroyed?: { min?: number; when: 'after-attacker' | 'with-unit' }
  damageReroll?: 'ones' | 'any'
  damageReduction?: number
  /** On a defender's effect: the Damage of up to `attacks` attacks a phase, or a whole turn (`per`), becomes 0, from the moment `when` allows. */
  zeroDamage?: { when: 'allocated' | 'saving-throw' | 'failed-save'; attacks: number; per?: 'turn' }
  /**
   * A characteristic set, or one no roll reads changed, as a Move bonus, which only a datasheet shows; a set Toughness or Wounds applies
   * before `toughness` and `wounds` add to it.
   */
  unitStat?: { kind: 'movement' | 'leadership' | 'objective-control' | 'toughness' | 'wounds'; add?: number; set?: number }
  /** The named ability the effect gives the unit, as Stealth, which a datasheet lists beside what it changes. */
  ability?: string
  /** The core ability its cover comes from, or null for ordinary cover in a sourced reading. */
  coverFrom?: { kind: 'core-ability'; id: string } | null
  /** Options of the unit's other rules this makes active together, as an enhancement that makes two Doctrina Imperatives active. */
  activates?: string[]
  activatesOptions?: (MenuOption & { sourceLabel?: string })[]
  /** Holds for the unit whose rule it is, not one it leads. */
  bearerOnly?: true
}
export type CombatRuleChoice = {
  label: string
  /** The reading's condition kinds with their display labels, missing from older projections. */
  conditionParts?: CombatChoiceCondition[]
  effects: CombatRuleEffect[]
  /** The named option this choice is one of, as a Doctrina Imperative, where it is not only a condition. */
  option?: string
  optionId?: string
  optionRuleRecord?: string
  optionAliases?: string[]
  /** One option for the whole army, as a Doctrina Imperative, rather than one for each unit, as an Order. */
  armyWide?: true
  /** The keyword the units a player selects gain, as Halo Override: only they have an army-wide option picked for it. */
  selected?: string
  /** The units the choice is for, as Spear Thrust gives both only to MOUNTED. */
  units?: { keywords: string[]; excludedKeywords?: string[] }
  /** VS Data wargear one model must carry all of for the choice to hold, as Thundercharge's two weapons. */
  carries?: string[]
  /** How many of a piece of `carries` that model needs where more than one, as Devoted to Pain's two macro-scalpels. */
  carriesCounts?: Record<string, number>
  /** A once-per-battle ability activated for one phase alone, as The Emperor's Shield: the simulator asks which (`usedIn`). */
  lasts?: 'phase'
  /**
   * VS Data's typed `wounds-remaining` condition, as a Damaged ability's; `only` where it is the choice's one condition, so the
   * battle's wounds decide the choice alone (`damageStateOf`).
   */
  woundsRemaining?: WoundsRemaining
}
export type WoundsRemaining = { min: number; max: number; only?: true }
/** A choice that lasts one `phase`, keeping in the other the effects it shares with the rule's choices that don't. */
export type UsedIn = { phase: CombatPhase; otherwise: CombatRuleEffect[] }
/** `source` names the unit whose ability it is, so a combined estimate can end it when that unit is destroyed (19.04). */
export type ActiveCombatRule = {
  name: string
  /** Keeps the rule apart from a namesake that is another record or none. */
  vsDataId?: string
  coreAbility?: string
  customAbility?: string
  source?: string
  appliedAs?: readonly string[]
  choiceRuleRecord?: string
  ownerPick?: number
  /** A copy the rule’s owner shares with another member of its Attached unit. */
  sharedByMember?: true
  heldBy?: string
  /** One of the unit's own abilities, a change of which the catalogue may credit to the unit's name (`combatRuleProfiles`). */
  own?: true
  /** The player switched on a rule that lets destroyed models answer their attackers, so it is always answered for. */
  switchedOn?: true
  effects: CombatRuleEffect[]
  /** Only in a shoot-then-fight sequence; each phase alone keeps all the rule's effects. */
  usedIn?: UsedIn
}

/** Whether the catalogue already counts this rule in a characteristic. */
export function combatRuleProjected(
  rule: Pick<ActiveCombatRule, 'name' | 'appliedAs' | 'vsDataId' | 'choiceRuleRecord' | 'customAbility'>,
  value: Pick<Characteristic, 'modifiers' | 'modifierRecords'> | undefined,
) {
  if (!value) return false
  if (value.modifierRecords) {
    const { ruleRecord } = combatChoiceRule(rule)
    if (ruleRecord || rule.customAbility) return Boolean(ruleRecord && value.modifierRecords.includes(ruleRecord))
  }
  return legacyModifierCredit(rule, value.modifiers)
}

function legacyModifierCredit(rule: Pick<ActiveCombatRule, 'name' | 'appliedAs'>, modifiers: readonly string[] | undefined) {
  const names = new Set([rule.name, ...(rule.appliedAs ?? [])].map(creditKey))
  return Boolean(modifiers?.some((source) => names.has(creditKey(source))))
}
const creditKey = (name: string) => plainQuotes(name).toLowerCase()

/** The VS Data record tells two Detachments' Stratagems of one name and cost apart. */
export const combatRuleKey = (rule: CombatRule) =>
  `${rule.source}:${rule.name}${rule.vsDataId ? `:${rule.vsDataId}` : ''}${rule.customAbility ? `#${rule.customAbility}` : ''}`
/**
 * The VS Data record keeps an active namesake, as a unit's own copy of an army rule, from standing for the army's; a custom ability is
 * active once alone.
 */
const activeKey = (rule: Pick<ActiveCombatRule, 'name' | 'vsDataId' | 'customAbility'>) =>
  rule.customAbility ? `custom#${rule.customAbility}` : rule.vsDataId ? `${rule.name}:${rule.vsDataId}` : rule.name

export function activeCombatRules(rules: readonly CombatRule[], choices: Readonly<Record<string, number>>) {
  const chosen = rules.map((rule) => {
    const choice = choices[combatRuleKey(rule)] ?? combatRuleDefault(rule)
    return { rule, options: combatRuleChoices(rule), at: choice - 1, ...(choice === BATTLE_PICK ? { pick: rule.battlePick } : {}) }
  })
  const activations = chosen.flatMap(({ rule, options, at }) => {
    const effects = options[at]?.effects.filter((effect) => effect.activates?.length || effect.activatesOptions?.length)
    return effects?.length ? [{ effects, targets: rule.choiceTargets }] : []
  })
  const active = new Map<string, { rule: ActiveCombatRule; ownBearer: boolean }>()
  for (const { rule, options, at, pick } of chosen) {
    const target = combatChoiceRule(rule)
    const wanted = activations.flatMap(({ effects, targets }) => activatedMenuOptions(effects, targets, target))
    const named = wanted.length ? shownRuleChoices(rule).map(combatChoiceOption) : []
    const together = uniqueBy(
      wanted.map((option) => named.find((choice) => sameChoiceOption(choice, option, combatTextKey)) ?? option),
      (option) => option.optionId ?? combatTextKey(option.label),
    )
    const held = pick?.selections ?? pick?.options.map((label) => ({ label }))
    const missing = held && together.filter((choice) => !held.some((option) => sameChoiceOption(choice, option, combatTextKey)))
    // The options another active rule keeps on join a battle's pick, as Adept of the Codex keeps Tactical Doctrine.
    const picked = missing?.length ? battlePickOf(rule, [...held!, ...missing]) : pick
    const joined = together.length && !pick ? effectsTogether(options, at, together) : undefined
    const effects = picked?.effects ?? joined ?? options[at]?.effects
    const usedIn = options[at]?.usedIn
    if (!effects) continue
    const key = ruleApplicationKey(rule)
    const previous = active.get(key)
    if (previous?.ownBearer && (rule.sharedByMember || rule.scope === 'nearby') && previous.rule.ownerPick !== rule.ownerPick) continue
    active.set(key, {
      ownBearer: Boolean(rule.ownBearer),
      rule: {
        name: rule.name,
        ...(rule.vsDataId ? { vsDataId: rule.vsDataId } : {}),
        ...(rule.choiceRuleRecord ? { choiceRuleRecord: rule.choiceRuleRecord } : {}),
        ...(rule.ownerPick !== undefined ? { ownerPick: rule.ownerPick } : {}),
        ...(rule.sharedByMember ? { sharedByMember: true as const } : {}),
        ...(rule.coreAbility ? { coreAbility: rule.coreAbility } : {}),
        ...(rule.customAbility ? { customAbility: rule.customAbility } : {}),
        source: rule.source,
        appliedAs: rule.appliedAs,
        heldBy: rule.heldBy,
        ...((rule.own ?? rule.scope === 'unit') ? { own: true as const } : {}),
        ...(effects.some(fightsBack) && !combatRuleDefault(rule) ? { switchedOn: true as const } : {}),
        effects,
        ...(usedIn ? { usedIn } : {}),
      },
    })
  }
  return [...active.values()].map(({ rule }) => rule)
}

/**
 * Each under the condition its chosen option states, or undefined where the rule lacks one of them, as once both Doctrina Imperatives are
 * active for a unit.
 */
function effectsTogether(
  options: readonly Pick<CombatRuleChoice, 'label' | 'effects' | 'option' | 'optionId' | 'optionRuleRecord' | 'optionAliases'>[],
  at: number,
  wanted: readonly ChoiceOption[],
) {
  const parts = options.map((choice) => {
    const [head, ...condition] = choice.label.split(' · ')
    const option = { ...combatChoiceOption(choice), label: head! }
    return { choice, option, condition: condition.join(' · ') }
  })
  const matches = (part: (typeof parts)[number], option: ChoiceOption) => sameChoiceOption(part.option, option, combatTextKey)
  const current = parts[at]
  const condition = current && wanted.some((option) => matches(current, option)) ? current.condition : ''
  const picked = wanted.map(
    (option) =>
      parts.find((part) => matches(part, option) && part.condition === condition) ??
      parts.find((part) => matches(part, option) && !part.condition),
  )
  return picked.every(Boolean) ? picked.flatMap((part) => part!.choice.effects) : undefined
}

/** A shared defence the roster already counts in this unit's characteristics, so no estimate can remove it. */
export const combatRuleHasAppliedSharedDefence = (rule: CombatRule) => rule.scope === 'attached' && Boolean(rule.appliedDefences?.length)
export type AppliedDefenceSource = string | { unit: string; actor: number; record: string }

/**
 * A rule that changes no roll but shows what it gives, as Combat Doctrines' [ASSAULT], leaves nothing uncalculated; one whose options all
 * show nothing, as Prototype Weapon System's, stays uncalculated.
 */
const actsBesideDamage = ({ reading }: CombatRule) =>
  Boolean(
    reading?.compiled &&
    !reading.compiled.choices.length &&
    !reading.legacy.length &&
    reading.shown?.choices.some((choice) => choice.effects.length),
  )

/** Worked out by `combatRetaliations` alone. */
export const fightsBack = (effect: CombatRuleEffect) =>
  effect.role === 'defender' && Boolean(effect.afterDestroyed || effect.mortalWounds?.onDestroyer)
/** An answer without its retaliation then leaves the whole rule out. */
export const onlyFightsBack = (rule: CombatRule) => {
  const effects = combatRuleChoices(rule).flatMap((choice) => choice.effects)
  return effects.length > 0 && effects.every(fightsBack)
}

/** Text retained by an old projection that has no recorded reading. */
export const unreadStoredCombatText = (rule: Pick<CombatRule, 'reading' | 'description'>) =>
  rule.reading ? '' : publishedFacts(rule.description)

/** The simulator leaves an old text-only rule or an unsupported typed rule out of its calculations. */
export const combatRuleNotCalculated = (rule: CombatRule, roles: readonly CombatRuleEffect['role'][]) =>
  Boolean(unreadStoredCombatText(rule)) ||
  (!rule.included &&
    !rule.appliedDefences?.length &&
    !combatRuleChoices(rule).length &&
    !actsBesideDamage(rule) &&
    ruleRoles(rule).some((role) => roles.includes(role)))

/** The player's choice by rule id, or its default. */
export function combatRuleSelections(rules: readonly CombatRule[], selections: Readonly<Record<string, number>>) {
  const all = uniqueBy(rules, combatRuleKey)
  const choices = Object.fromEntries(
    all.map((rule) => {
      const selected = selections[rule.id]
      return [
        combatRuleKey(rule),
        selected === undefined ? combatRuleDefault(rule) : combatRuleChoiceUnavailable(rule, selected) ? 0 : selected,
      ]
    }),
  )
  return {
    rules: all,
    choices,
    active: (subset: readonly CombatRule[]) => activeCombatRules(subset, choices),
    appliedDefenceSources: (subset: readonly CombatRule[]): AppliedDefenceSource[] =>
      subset.filter(combatRuleHasAppliedSharedDefence).map((rule) => {
        const { ruleRecord } = combatChoiceRule(rule)
        return rule.ownerPick !== undefined && ruleRecord ? { unit: rule.source, actor: rule.ownerPick, record: ruleRecord } : rule.source
      }),
  }
}

type Bracketed = Pick<CombatRuleChoice, 'label' | 'woundsRemaining'>

/** The wounds a choice holds under, among any other condition, as VS Data types them. */
export const choiceWoundsRemaining = (choice: Bracketed): WoundsRemaining | null =>
  choice.woundsRemaining ?? labelledWoundsRemaining(choice.label)

/** Only where the choice holds under its wounds alone, so the battle's wounds pick it. */
export function damageStateOf(choice: Bracketed): WoundsRemaining | null {
  const range = choiceWoundsRemaining(choice)
  return range?.only ? range : null
}

/**
 * A choice frozen before `woundsRemaining` gave its range by its label, as "1–6 wounds remaining".
 */
function labelledWoundsRemaining(label: string): WoundsRemaining | null {
  const parts = label.split(' · ')
  for (const part of parts) {
    const range = /^(?:This model has )?(\d+)[-–](\d+) wounds remaining$/.exec(part)
    if (range) return { min: Number(range[1]), max: Number(range[2]), ...(parts.length === 1 ? { only: true as const } : {}) }
  }
  return null
}

/** Only a lone model has one wounds count to read, so a squad keeps the rule's default. */
export function combatDamageStateSelections(
  rules: readonly CombatRule[],
  { models, damage, wounds }: { models: number; damage: number; wounds?: number },
): Record<string, number> {
  if (!wounds || models !== 1) return {}
  const left = wounds - damage
  return Object.fromEntries(
    rules.flatMap((rule) => {
      const states = combatRuleChoices(rule).flatMap((choice, index) => {
        const range = damageStateOf(choice)
        return range ? [{ selection: index + 1, ...range }] : []
      })
      return states.length ? [[rule.id, states.find(({ min, max }) => left >= min && left <= max)?.selection ?? 0]] : []
    }),
  )
}

/** Alternatives of keyword terms, and terms that rule a unit out; null where the words name no restriction. */
export type CombatTarget = { excluded: string[]; allowed: string[][] }

/** What the target leaves out is read by `excludedBy` where that is not the whole unit. */
export function combatTargetAdmits(target: CombatTarget | null, keywords: readonly string[], excludedBy = keywords) {
  if (!target) return true
  const matching = (held: readonly string[]) => {
    const known = held.map(combatTextKey)
    return (phrase: string) => combatKeywordPhraseMatches(combatTextKey(phrase), known)
  }
  if (target.excluded.some(matching(excludedBy))) return false
  const matches = matching(keywords)
  return !target.allowed.length || target.allowed.some((alternative) => alternative.every(matches))
}

const compiledRule = (rule: CombatRule) => rule.reading?.compiled
const ruleRoles = (rule: CombatRule) => rule.reading?.roles ?? []

type ListedChoice = Pick<
  CombatRuleChoice,
  'label' | 'effects' | 'option' | 'optionId' | 'optionRuleRecord' | 'optionAliases' | 'woundsRemaining' | 'lasts'
> & {
  usedIn?: UsedIn
}

export function withCombatChoiceAllowances(rules: CombatRule[], allowances: readonly BattleChoiceAllowance[]) {
  if (!allowances.length) return rules
  return rules.map((rule) => {
    const base = rule.reading?.picks ?? 1
    const options = shownRuleChoices(rule).map(combatChoiceOption)
    if (options.length < 2) return rule
    const extent = choiceAllowance(combatChoiceRule(rule), options, base, allowances)
    return extent.limit > base || extent.also ? { ...rule, choiceAllowance: extent } : rule
  })
}

export const combatRulePickLimit = (rule: CombatRule) => rule.choiceAllowance?.limit ?? rule.reading?.picks ?? 1
const offersCombinations = (rule: CombatRule) => Boolean(rule.reading?.picks || combatRulePickLimit(rule) > 1)

/** Saved numbers are the singles followed by combinations, grouped in order of increasing size. */
export function combatRuleChoices(rule: CombatRule): ListedChoice[] {
  const compiled = ruleChoices(rule, compiledRule(rule)).map(reachingCarriers)
  const choices = singleChoices(rule, compiled)
  const { also, alsoOption } = rule.choiceAllowance ?? {}
  const bonus = compiled.findIndex((choice) => {
    const option = combatChoiceOption(choice)
    return alsoOption ? sameChoiceOption(option, alsoOption) : option.label === also
  })
  if (!offersCombinations(rule) && bonus < 0) return choices
  return optionPicks(choices.length, combatRulePickLimit(rule)).map((picked) => {
    const sources = bonus < 0 || picked.includes(bonus) ? picked : [...picked, bonus]
    const effects = sources.flatMap((at) => choices[at]!.effects)
    return picked.length === 1
      ? { ...choices[picked[0]!]!, effects }
      : { label: picked.map((at) => choices[at]!.label).join(' and '), effects }
  })
}

/** A number beyond the legal menu stays unavailable even if another build or an earlier simulator offered it. */
export function combatRuleChoiceUnavailable(rule: CombatRule, choice: number) {
  if (choice <= 0 || rule.included) return false
  const count = combatRuleChoices(rule).length
  return (count > 0 || offersCombinations(rule)) && choice > count
}

// A one-phase choice reaching both phases has its Fight use at its original number and its Shooting use after the singles.
function singleChoices(rule: CombatRule, compiled: CombatRuleChoice[]): ListedChoice[] {
  if (rule.reading?.picks) return compiled.map(listedChoice)
  const splits = (choice: CombatRuleChoice) =>
    choice.lasts === 'phase' && COMBAT_PHASES.every((phase) => choice.effects.some((effect) => effect.phases.includes(phase)))
  if (!compiled.some(splits)) return compiled.map(listedChoice)
  // An activation can time an effect that the unit also has as a standing rule.
  const effectKey = ({ lasts: _lasts, allAttackers: _allAttackers, ...effect }: CombatRuleEffect) => JSON.stringify(effect)
  const standing = new Map(
    compiled.flatMap((choice) => (splits(choice) ? [] : choice.effects.map((effect) => [effectKey(effect), effect] as const))),
  )
  const usedIn = (choice: CombatRuleChoice, phase: CombatPhase) => ({
    label: usedInLabel(choice, phase),
    effects: choice.effects,
    ...listedOption(choice),
    usedIn: {
      phase,
      otherwise: choice.effects.flatMap((effect) => {
        const kept = standing.get(effectKey(effect))
        return kept ? [kept] : []
      }),
    },
  })
  return [
    ...compiled.map((choice) => (splits(choice) ? usedIn(choice, 'melee') : listedChoice(choice))),
    ...compiled.flatMap((choice) => (splits(choice) ? [usedIn(choice, 'ranged')] : [])),
  ]
}

/** A choice used in one phase (`usedIn`) keeps only its `otherwise` effects in the other. */
export function ruleInSequence({ usedIn, ...rule }: ActiveCombatRule): ActiveCombatRule {
  if (!usedIn) return rule
  const within = (effects: CombatRuleEffect[], phase: CombatPhase) =>
    effects.flatMap((effect) => (effect.phases.includes(phase) ? [{ ...effect, phases: [phase] }] : []))
  return {
    ...rule,
    effects: [...within(rule.effects, usedIn.phase), ...within(usedIn.otherwise, usedIn.phase === 'ranged' ? 'melee' : 'ranged')],
  }
}

const USED_IN = { ranged: 'Used in shooting', melee: 'Used in the fight' } as const
/** The phase it is used in stands for the ability's activation. */
/** Its label and effects, with the wounds it holds under where VS Data types them; a combination or a phase's use holds none. */
const listedChoice = ({ label, effects, woundsRemaining, lasts, ...choice }: CombatRuleChoice) => ({
  label,
  effects,
  ...listedOption(choice),
  ...(woundsRemaining ? { woundsRemaining } : {}),
  ...(lasts ? { lasts } : {}),
})

const listedOption = ({
  option,
  optionId,
  optionRuleRecord,
  optionAliases,
}: Pick<CombatRuleChoice, 'option' | 'optionId' | 'optionRuleRecord' | 'optionAliases'>) =>
  optionId ? { option, optionId, optionRuleRecord, optionAliases } : {}

const usedInLabel = (choice: CombatRuleChoice, phase: CombatPhase) =>
  choiceConditions(choice).some(({ kind }) => kind === 'activated')
    ? choice.label.replace(ACTIVATED_CONDITION, USED_IN[phase])
    : `${choice.label} · ${USED_IN[phase]}`

/** By their place among the first choices, for a rule whose player applies several options together; null for any other. */
export const combatRuleOptionPicks = (rule: CombatRule) =>
  offersCombinations(rule)
    ? optionPicks(singleChoices(rule, ruleChoices(rule, compiledRule(rule))).length, combatRulePickLimit(rule))
    : null

/** Each option alone, then every combination of two or more, the smaller first and each in their order. */
function optionPicks(count: number, limit: number) {
  const picks = Array.from({ length: count }, (_, at) => [at])
  const extend = (size: number, from: number, picked: readonly number[]) => {
    if (picked.length === size) {
      picks.push([...picked])
      return
    }
    for (let at = from; at <= count - (size - picked.length); at++) extend(size, at + 1, [...picked, at])
  }
  for (let size = 2; size <= Math.min(count, limit); size++) extend(size, 0, [])
  return picks
}

/**
 * The reading with no condition left for the player to check, or undefined where each states one; an option read more than one way, as a
 * Doctrina Imperative is for BATTLELINE, gives its fullest.
 */
export function standingReading(rule: CombatRule, readings: readonly CombatRuleChoice[]): CombatRuleChoice | undefined {
  const holds = (choice: CombatRuleChoice) =>
    choiceConditions(choice).every(({ kind }) => kind === 'option' || (kind === 'for-units' && rule.keywords))
  return readings.filter(holds).toSorted((a, b) => b.effects.length - a.effects.length)[0]
}

/** Null where none of them holds on its own: a condition the battle doesn't record, as a charge, stays the player's to switch on. */
export function battlePickOf(rule: CombatRule, options: readonly (string | ChoiceOption)[]): BattlePick | null {
  const readings = shownRuleChoices(rule).map(reachingCarriers)
  const picked = options.flatMap((saved) => {
    const option = typeof saved === 'string' ? { label: saved } : saved
    const named = readings.filter((choice) => choice.option && sameChoiceOption(combatChoiceOption(choice), option, combatTextKey))
    const read = standingReading(rule, named)
    if (!read) return []
    const resolved = option.optionId ? combatChoiceOption(read) : option
    return [{ option: { ...resolved, label: option.optionId ? battleOptionLabel(resolved.label) : resolved.label }, effects: read.effects }]
  })
  if (!picked.length) return null
  const selections = picked.map(({ option }) => option)
  return {
    options: selections.map(({ label }) => label),
    ...(selections.some(({ optionId }) => optionId) ? { selections } : {}),
    effects: picked.flatMap(({ effects }) => effects),
  }
}

export function combatChoiceOption(
  choice: Pick<CombatRuleChoice, 'label' | 'option' | 'optionId' | 'optionRuleRecord' | 'optionAliases'>,
): ChoiceOption {
  return {
    label: choice.option ?? choice.label,
    ...(choice.optionId ? { optionId: choice.optionId } : {}),
    ...(choice.optionRuleRecord ? { ruleRecord: choice.optionRuleRecord } : {}),
    ...(choice.optionAliases ? { aliases: choice.optionAliases } : {}),
  }
}

/** Explicit activations reach only their menu. Earlier facts can name its menu or only its options. */
export function activatedMenuOptions(
  effects: readonly CombatRuleEffect[],
  legacyTargets: readonly ChoiceRule[] | undefined,
  menu: ChoiceRule,
): ChoiceOption[] {
  const legacy = !legacyTargets?.length || legacyTargets.some((candidate) => sameChoiceRule(candidate, menu, combatTextKey))
  return effects.flatMap(({ activates, activatesOptions }) => [
    ...(activatesOptions ?? []).filter(({ ruleRecord }) => ruleRecord === menu.ruleRecord),
    ...(legacy
      ? (activates ?? [])
          .filter((label) => !activatesOptions?.some(({ sourceLabel }) => sourceLabel === undefined || sourceLabel === label))
          .map((label) => ({ label }))
      : []),
  ])
}

export type RecordedCombatPick = ChoiceRule & { options: readonly string[]; selections?: readonly ChoiceOption[] }

/** Loads the options on which each rule starts (`battlePickOf`). */
export function withBattlePicks(rules: readonly CombatRule[], picks: readonly RecordedCombatPick[] | undefined): CombatRule[] {
  return rules.map((rule) => {
    const required = rule.requiresOption
    // Only the typed selections read from the unit's battle log establish a prerequisite.
    if (
      required &&
      combatRuleChoices(rule).length === 1 &&
      picks?.some(
        ({ ruleRecord, selections }) =>
          ruleRecord === required.ruleRecord &&
          selections?.some(({ ruleRecord: menu, optionId }) => menu === ruleRecord && optionId === required.optionId),
      )
    )
      return { ...rule, battleDefault: 1 }
    const target = combatChoiceRule(rule)
    const pick = rule.scope === 'stratagem' ? undefined : picks?.find((saved) => sameChoiceRule(saved, target, exactChoiceName))
    const options = pick?.selections ?? pick?.options
    const battlePick = options?.length ? battlePickOf(rule, options) : null
    return battlePick ? { ...rule, battlePick } : rule
  })
}

/**
 * Its effects reach only the models carrying the wargear it needs, so it stays while any of them does, as Devoted to Pain while one Talos
 * carries two macro-scalpels.
 */
function reachingCarriers(choice: CombatRuleChoice): CombatRuleChoice {
  const carries = carriesNeeded(choice)
  return carries ? { ...choice, effects: choice.effects.map((effect) => ({ ...effect, carries })) } : choice
}

/** With the weapon abilities that change no roll, as [ASSAULT], for a datasheet that shows all a rule gives. */
export const shownRuleChoices = (rule: CombatRule) => ruleChoices(rule, rule.reading?.shown ?? rule.reading?.compiled)

function ruleChoices(rule: CombatRule, compiled: ReturnType<typeof compiledRule>): CombatRuleChoice[] {
  if (rule.included) return []
  if (compiled)
    return compiled.choices.map((choice) => ({
      ...choice,
      effects: choice.effects.flatMap((effect) => {
        const next = { ...effect }
        if (rule.appliedDefences?.includes('save')) {
          delete next.save
          delete next.improveSave
        }
        if (rule.appliedDefences?.includes('invulnerable-save')) delete next.invulnerable
        if (rule.appliedDefences?.includes('toughness')) delete next.toughness
        return Object.keys(next).some(
          (field) =>
            !['role', 'phases', 'weapon', 'targetKeywords', 'excludedTargetKeywords', 'condition', 'lasts', 'allAttackers'].includes(field),
        )
          ? [next]
          : []
      }),
    }))
  return rule.reading?.legacy ?? []
}

/**
 * What VS Data's record says of a rule's place: whether it issues Orders and to whom, which units it reaches, and the keywords it
 * restricts its recipients to.
 */
export type CombatJudging = {
  orders?: { target: CombatTarget | null }
  selectsOther?: true
  leading?: true
  reachesAttached?: true
  recipient?: true
  target: CombatTarget | null
  recipientTarget?: CombatTarget | null
}

/**
 * What VS Data's record decides of a rule (`recordedCombatText`), including a reading for each placement.
 */
export type CombatText = { judging: CombatJudging; readingFor: (rule: CombatRule) => CombatReading }

/** Null when the rule takes no part. */
export function judgedCombatRule(rule: CombatRule, judge: CombatRuleJudge, text: CombatText): CombatRule | null {
  const { judging } = text
  const read = (placed: CombatRule): CombatRule => ({ ...placed, reading: text.readingFor(placed) })
  let scope = rule.scope
  // Orders reach any unit an officer chooses, so every unit fields the army rule and officers' own copies step aside.
  if (judging.orders)
    return judge.origin === 'army' && combatTargetAdmits(judging.orders.target, judge.keywords)
      ? read({ ...rule, keywords: judge.keywords })
      : null
  if (judge.origin === 'army') return null
  if (judge.origin === 'own') {
    if (judging.selectsOther) return null
    scope = judge.attached && judging.leading ? 'attached' : 'unit'
  } else if (judge.origin === 'support') {
    if (judge.attached && judging.reachesAttached) scope = 'attached'
    else if (judging.recipient) scope = 'nearby'
    else return null
  }
  const judged = read({ ...rule, scope, keywords: judge.keywords, ...(judge.origin === 'own' ? { own: true as const } : {}) })
  if (!combatRuleIsRelevant(judged)) return null
  if (combatTargetAdmits(judging.target, scope === 'stratagem' ? judge.unitKeywords : judge.keywords, judge.printedOn)) return judged
  // A stratagem that targets another unit for this one's benefit, as Solar Pulse's CRYPTEK target reaches Immortals, holds while any unit
  // it can target stands.
  const sources =
    scope === 'stratagem' && judging.recipient !== undefined && combatTargetAdmits(judging.recipientTarget ?? null, judge.keywords)
      ? judge.supportKeywords.filter(({ keywords }) => combatTargetAdmits(judging.target, keywords))
      : []
  if (!sources.length) return null
  const picks = sources.map(({ pick }) => pick)
  return picks.every((pick) => pick !== undefined) ? { ...judged, sourcePicks: picks } : judged
}

function combatRuleIsRelevant(rule: CombatRule) {
  const compiled = compiledRule(rule)
  return (
    (compiled ? compiled.choices.some((choice) => choice.effects.length) : ruleRoles(rule).length > 0) ||
    namesOptions(shownRuleChoices(rule))
  )
}

export function combatEffectAppliesTo(effect: CombatRuleEffect, role: CombatRuleEffect['role'], opposingKeywords?: readonly string[]) {
  return effect.role === role && (opposingKeywords === undefined || matchesEffectTarget(effect, opposingKeywords))
}

export function combatRuleAppliesTo(rule: CombatRule, role: CombatRuleEffect['role'], opposingKeywords?: readonly string[]) {
  if (rule.battlePick?.effects.some((effect) => combatEffectAppliesTo(effect, role, opposingKeywords))) return true
  const compiled = compiledRule({ ...rule, included: false })
  if (compiled)
    return compiled.choices.some((choice) => choice.effects.some((effect) => combatEffectAppliesTo(effect, role, opposingKeywords)))
  const choices = combatRuleChoices({ ...rule, included: false })
  return (
    choices.some((choice) => choice.effects.some((effect) => combatEffectAppliesTo(effect, role, opposingKeywords))) ||
    (role === 'defender' && Boolean(rule.appliedDefences?.length)) ||
    (Boolean(rule.included) && ruleRoles(rule).includes(role))
  )
}

export function combatRuleDefault(rule: CombatRule) {
  if (rule.battlePick) return BATTLE_PICK
  if (rule.included) return 0
  if (rule.battleDefault) return rule.battleDefault
  const compiled = compiledRule(rule)
  if (compiled) return compiled.defaultChoice
  return rule.reading?.legacyDefault ?? 0
}

/** The held keywords with the granted one, or null where one of them already does as much. */
export function withGrantedKeyword(held: readonly string[], keyword: string): string[] | null {
  return (
    withGrantedOccurrence(
      held.map((label, index) => ({ label, ability: combatKeyword(label), index, mechanic: undefined })),
      keyword,
    )?.map(({ label }) => label) ?? null
  )
}

type KeywordOccurrence = ReturnType<typeof weaponKeywordOccurrences>[number]
function withGrantedOccurrence(
  held: readonly Pick<KeywordOccurrence, 'label' | 'ability' | 'mechanic' | 'index'>[],
  keyword: string,
): { label: string; mechanic?: KeywordOccurrence['mechanic'] }[] | null {
  if (held.some(({ label }) => combatTextKey(label) === combatTextKey(keyword))) return null
  const numbered = combatKeyword(keyword)
  if (numbered?.amount === undefined || numbered.target) return [...held, { label: keyword }]
  const [low, high] = amountBounds(numbered.amount)
  const outdone = new Set<number>()
  for (const { index, ability: previous } of held) {
    if (previous?.kind !== numbered.kind || previous.amount === undefined) continue
    const [minimum, maximum] = amountBounds(previous.amount)
    // One held for some targets alone never makes a grant for every target needless, but one it outdoes is gone.
    if (!previous.target && minimum >= high) return null
    if (low >= maximum) outdone.add(index)
  }
  return [...held.filter(({ index }) => !outdone.has(index)), { label: keyword }]
}

export function combatRuleProfiles(
  sheet: Datasheet,
  rules: readonly ActiveCombatRule[],
  role: CombatRuleEffect['role'],
  targetKeywords: readonly string[] = [],
  opposingRules: readonly ActiveCombatRule[] = [],
): Datasheet {
  const scoped: { rule: ActiveCombatRule; role: CombatRuleEffect['role']; keywords: readonly string[] }[] = [
    ...rules.map((rule) => ({ rule, role, keywords: targetKeywords })),
    ...opposingRules.map((rule) => ({
      rule,
      role: role === 'attacker' ? ('defender' as const) : ('attacker' as const),
      keywords: sheet.keywords,
    })),
  ]
  // The catalogue credits the unit's name, not the ability, as Ezekiel for the Book of Salvation, so the unit's own rules read as already
  // applied only as far as the printed change goes, and a second ability's bonus still applies.
  const unitCredited = (value: Characteristic | undefined): value is Characteristic & { baseValue: string } =>
    value?.baseValue !== undefined && !value.modifierRecords && legacyModifierCredit({ name: sheet.name }, value.modifiers)
  return {
    ...sheet,
    profiles: sheet.profiles.map((profile) => {
      const phase = weaponPhase(profile.type)
      if (!phase) return profile
      let values = profile.values
      const printedKeywords = profile.values.find((value) => datasheetCharacteristicKind(value.name) === 'keywords')
      const occurrences = weaponKeywordOccurrences(printedKeywords)
      const weaponKinds = new Set(occurrences.map(({ ability }) => ability?.kind))
      const adjustments = new Map<DatasheetCharacteristicKind, Adjustment>()
      const reaches = (effect: CombatRuleEffect, effectRole: CombatRuleEffect['role'], keywords: readonly string[]) =>
        effect.role === effectRole &&
        effect.phases.includes(phase) &&
        !effect.condition &&
        !(effect.requiresWeaponKeyword && !weaponKinds.has(combatKeywordKind(effect.requiresWeaponKeyword))) &&
        !(effect.lacksWeaponKeyword && weaponKinds.has(combatKeywordKind(effect.lacksWeaponKeyword))) &&
        matchesEffectTarget(effect, keywords) &&
        reachesWeapon(effect, profile)
      const originalOf = (kind: DatasheetCharacteristicKind) =>
        profile.values.find((value) => datasheetCharacteristicKind(value.name) === kind)
      // What is left of each printed change for the unit's own rules to spend, once the rules credited by their own names take their
      // share.
      const unitChange = new Map<DatasheetCharacteristicKind, number | undefined>()
      for (const { rule, role: effectRole, keywords } of scoped)
        for (const effect of rule.effects) {
          const added = plainAdd(effect.characteristic)
          if (added === undefined || effect.characteristic!.unitScaled || effectRole !== role || !reaches(effect, effectRole, keywords))
            continue
          const original = originalOf(effect.characteristic!.kind)
          if (!unitCredited(original) || !combatRuleProjected(rule, original)) continue
          const kind = effect.characteristic!.kind
          const left = unitChange.has(kind) ? unitChange.get(kind) : printedChange(original)
          unitChange.set(kind, left === undefined ? undefined : left - added)
        }
      // Each credit to the unit's name stands for one rule, even where a rule credited by its own name is switched off and leaves its
      // share in the printed change.
      const unitSpends = new Map<DatasheetCharacteristicKind, number>()
      const spendsUnitCredit = (rule: ActiveCombatRule, modifier: NonNullable<CombatRuleEffect['characteristic']>) => {
        const original = originalOf(modifier.kind)
        const add = plainAdd(modifier)
        if (!rule.own || !unitCredited(original) || add === undefined) return false
        const spent = unitSpends.get(modifier.kind) ?? 0
        if (spent >= (original.modifiers?.filter((source) => creditKey(source) === creditKey(sheet.name)).length ?? 0)) return false
        const left = unitChange.has(modifier.kind) ? unitChange.get(modifier.kind) : printedChange(original)
        if (left === undefined || (add > 0 ? left < add : left > add)) return false
        unitChange.set(modifier.kind, left - add)
        unitSpends.set(modifier.kind, spent + 1)
        return true
      }
      // An added keyword covers the grant only where it is of its kind, has no narrower targets and, where both are numbered, is at the
      // least as strong as the grant at its most.
      const unitAddedKeyword = (rule: ActiveCombatRule, effect: CombatRuleEffect, printed: Characteristic | undefined) => {
        const keyword = effect.keyword!
        if (!rule.own || !unitCredited(printed)) return false
        const before = new Set(splitWeaponKeywords(printed.baseValue).map(combatTextKey))
        const granted = combatKeyword(keyword)
        const grantedTarget = granted?.target ?? effectTarget(effect)
        return occurrences.some(({ label, ability: held }) => {
          if (held?.kind !== combatKeywordKind(keyword) || before.has(combatTextKey(label))) return false
          if (held?.target && !(grantedTarget && sameTarget(held.target, grantedTarget))) return false
          if (held?.critical !== undefined && granted?.critical !== undefined && held.critical > granted.critical) return false
          if (granted?.amount === undefined || held?.amount === undefined) return true
          return amountBounds(held.amount)[0] >= amountBounds(granted.amount)[1]
        })
      }
      const lost: KeywordLoss[] = []
      for (const { rule, role: effectRole, keywords } of scoped)
        for (const effect of rule.effects) {
          if (!reaches(effect, effectRole, keywords)) continue
          const lostKind = effect.lostKeyword && combatKeywordKind(effect.lostKeyword)
          if (lostKind) {
            const loss = { kind: lostKind, source: rule.name }
            if (effect.keyword) {
              const label = combatKeyword(effect.lostKeyword!)?.amount === undefined ? undefined : combatTextKey(effect.lostKeyword!)
              values = values.map((value) =>
                datasheetCharacteristicKind(value.name) === 'keywords' ? withoutKeywords(value, [{ ...loss, label }]) : value,
              )
            } else lost.push(loss)
          }
          if (effect.characteristic) {
            const modifier = effect.characteristic
            const original = originalOf(modifier.kind)
            if (modifier.unitScaled || effectRole !== role || !(combatRuleProjected(rule, original) || spendsUnitCredit(rule, modifier))) {
              const adjustment = adjustments.get(modifier.kind) ?? { positive: 0, negative: 0, exclusive: 0, dice: [], sources: [] }
              const add = modifier.add ?? 0
              if (modifier.set !== undefined) adjustment.set = modifier.set
              if (modifier.multiply !== undefined) adjustment.multiply = (adjustment.multiply ?? 1) * modifier.multiply
              if (modifier.divide !== undefined) adjustment.divide = (adjustment.divide ?? 1) * modifier.divide
              if (typeof add === 'object') adjustment.dice.push(add)
              else if (modifier.nonCumulative) adjustment.exclusive = Math.min(adjustment.exclusive, add)
              else if (add < 0) adjustment.negative += add
              else adjustment.positive += add
              adjustment.sources.push(rule.name)
              adjustments.set(modifier.kind, adjustment)
            }
          }
          if (effect.keyword) {
            const keyword = effect.keyword
            const existing = values.find((value) => datasheetCharacteristicKind(value.name) === 'keywords')
            // The catalogue may print a granted keyword in its own words, so one it credits to this rule counts by kind.
            if (
              effectRole === role &&
              ((combatRuleProjected(rule, printedKeywords) && weaponKinds.has(combatKeywordKind(keyword))) ||
                unitAddedKeyword(rule, effect, printedKeywords))
            )
              continue
            const granted = withGrantedOccurrence(weaponKeywordOccurrences(existing), keyword)
            if (!granted) continue
            const next = {
              ...withWeaponKeywordOccurrences(existing ?? { name: 'Keywords', value: '' }, granted),
              baseValue: existing?.baseValue ?? existing?.value ?? '',
              modifiers: [...new Set([...(existing?.modifiers ?? []), rule.name])],
            }
            values = existing ? values.map((value) => (value === existing ? next : value)) : [...values, next]
          }
        }
      values = values.map((value) => {
        const kind = datasheetCharacteristicKind(value.name)
        if (kind === 'keywords' && (lost.length || profile.withAbilities?.length)) {
          const kept = lost.length ? withoutKeywords(value, lost) : value
          return profile.withAbilities?.length ? withoutWeakerAnti(kept) : kept
        }
        const adjustment = adjustments.get(kind)
        if (!adjustment) return value
        const existingImprovement =
          kind === 'armour-penetration' && value.baseValue
            ? Math.min(0, Number(printedArmourPenetration(value.value)) - Number(printedArmourPenetration(value.baseValue)))
            : 0
        const add = adjustment.positive + Math.min(adjustment.negative, adjustment.exclusive - existingImprovement)
        return adjustedCharacteristic(
          value,
          add,
          adjustment.sources,
          adjustment.set,
          adjustment.multiply,
          adjustment.divide,
          adjustment.dice,
        )
      })
      return { ...profile, values }
    }),
  }
}

type Characteristic = Datasheet['profiles'][number]['values'][number]
type Adjustment = {
  positive: number
  negative: number
  exclusive: number
  set?: number | DiceExpression
  multiply?: number
  divide?: number
  dice: DiceExpression[]
  sources: string[]
}

/** The least and most a numbered ability can be, by which a stronger instance of it replaces a weaker one. */
function amountBounds(amount: number | DiceExpression): [number, number] {
  return typeof amount === 'number' ? [amount, amount] : [amount.dice + amount.bonus, amount.dice * amount.sides + amount.bonus]
}

type KeywordTarget = { keywords: readonly string[]; excluded: boolean }
/** As a weapon keyword's own targets are written; undefined for any or both. */
function effectTarget({ targetKeywords, excludedTargetKeywords }: CombatRuleEffect): KeywordTarget | undefined {
  if (targetKeywords && !excludedTargetKeywords) return { keywords: targetKeywords, excluded: false }
  if (excludedTargetKeywords && !targetKeywords) return { keywords: excludedTargetKeywords, excluded: true }
  return undefined
}
const sameTarget = (left: KeywordTarget, right: KeywordTarget) => {
  const keys = (target: KeywordTarget) => [...new Set(target.keywords.map(combatTextKey))].toSorted((a, b) => a.localeCompare(b)).join('/')
  return left.excluded === right.excluded && keys(left) === keys(right)
}

/** A baked-in grant can add Anti 3+ to a profile that already has Anti 2+ against the same targets. */
function withoutWeakerAnti(value: Characteristic): Characteristic {
  const keywords = weaponKeywordOccurrences(value)
  const anti = keywords.flatMap(({ index, ability }) => {
    return ability?.kind === 'anti' && ability.target && ability.critical !== undefined
      ? [{ index, target: ability.target, critical: ability.critical }]
      : []
  })
  const weaker = new Set(
    anti
      .filter((ability) => anti.some((other) => other.critical < ability.critical && sameTarget(other.target, ability.target)))
      .map(({ index }) => index),
  )
  return weaker.size
    ? withWeaponKeywordOccurrences(
        value,
        keywords.filter(({ index }) => !weaker.has(index)),
      )
    : value
}

/** Only a plain addition can be what a credit to the unit's name stands for. */
function plainAdd(modifier: CombatRuleEffect['characteristic']) {
  if (!modifier || typeof modifier.add !== 'number' || !modifier.add) return undefined
  return modifier.set === undefined && modifier.multiply === undefined && modifier.divide === undefined ? modifier.add : undefined
}

/** Undefined unless both are plain numbers or rolls of the same dice. */
function printedChange({ value, baseValue }: Characteristic & { baseValue: string }) {
  const plain = /^(-?\d+)[+"]?$/
  const [now, before] = [plain.exec(value), plain.exec(baseValue)]
  if (now && before) return Number(now[1]) - Number(before[1])
  const [rolled, printed] = [diceExpression(value), diceExpression(baseValue)]
  return rolled && printed && rolled.dice === printed.dice && (!rolled.dice || rolled.sides === printed.sides)
    ? rolled.bonus - printed.bonus
    : undefined
}

const diceText = ({ dice, sides, bonus }: DiceExpression) =>
  dice ? `${dice === 1 ? '' : dice}D${sides}${bonus ? `+${bonus}` : ''}` : String(bonus)

type KeywordLoss = { kind: string; source: string; label?: string }

/** Credits the rules that remove them. */
function withoutKeywords(value: Characteristic, lost: readonly KeywordLoss[]): Characteristic {
  const held = weaponKeywordOccurrences(value)
  const kindOf = ({ label, ability }: (typeof held)[number]) => ability?.kind ?? (value.mechanics ? undefined : combatKeywordKind(label))
  const removes = (loss: KeywordLoss, keyword: (typeof held)[number]) =>
    loss.kind === kindOf(keyword) && (loss.label === undefined || loss.label === combatTextKey(keyword.label))
  const kept = held.filter((keyword) => !lost.some((loss) => removes(loss, keyword)))
  if (kept.length === held.length) return value
  const sources = lost.filter((loss) => held.some((keyword) => removes(loss, keyword))).map((loss) => loss.source)
  return {
    ...withWeaponKeywordOccurrences(value, kept),
    ...(!kept.length ? { value: '-' } : {}),
    baseValue: value.baseValue ?? value.value,
    modifiers: [...new Set([...(value.modifiers ?? []), ...sources])],
  }
}

/**
 * A result that is no one roll of same-size dice with a bonus, as a multiplied roll, is written in a form no weapon parses, so the weapon
 * is refused rather than approximated.
 */
function rolledCharacteristic(starting: string, multiply: number, divide: number, dice: readonly DiceExpression[]) {
  const printed = diceExpression(starting)
  if (!printed) return null
  if (multiply !== 1 && printed.dice) return `${multiply}×(${starting})`
  if (divide !== 1 && printed.dice) return `(${starting})÷${divide}`
  const rolled = [{ ...printed, bonus: Math.ceil((printed.bonus * multiply) / divide) }, ...dice]
  const sides = new Set(rolled.flatMap((part) => (part.dice ? [part.sides] : [])))
  if (sides.size > 1) return rolled.map(diceText).join('+')
  return diceText({
    dice: rolled.reduce((total, part) => total + part.dice, 0),
    sides: sides.values().next().value ?? 6,
    bonus: rolled.reduce((total, part) => total + part.bonus, 0),
  })
}

/** Records its sources; a value it cannot apply to stays as it is. */
export function adjustedCharacteristic(
  value: Characteristic,
  add: number,
  sources: readonly string[],
  set?: number | DiceExpression,
  multiply = 1,
  divide = 1,
  dice: readonly DiceExpression[] = [],
): Characteristic {
  const kind = datasheetCharacteristicKind(value.name)
  const printed = kind === 'armour-penetration' ? printedArmourPenetration(value.value) : value.value
  const given = set === undefined ? printed : typeof set === 'number' ? String(set) : diceText(set)
  const rolls = kind === 'attacks' || kind === 'damage'
  const starting = rolls && (multiply !== 1 || divide !== 1 || dice.length) ? rolledCharacteristic(given, multiply, divide, dice) : given
  if (starting === null) return value
  let adjusted: string
  if (rolls && !/^\d+$/.test(starting)) {
    const parsed = diceExpression(starting)
    if (!parsed) adjusted = add ? `${starting}${add > 0 ? '+' : ''}${add}` : starting
    else {
      if (!parsed.dice || parsed.bonus + add < 0) return value
      adjusted = diceText({ ...parsed, bonus: parsed.bonus + add })
    }
  } else {
    if (!/^-?\d+[+"]?$/.test(starting)) return value
    const next = Number.parseInt(starting) + add
    const bounded =
      kind === 'armour-penetration'
        ? Math.min(0, next)
        : kind === 'ballistic-skill' || kind === 'weapon-skill'
          ? Math.max(2, Math.min(6, next))
          : Math.max(1, next)
    adjusted = `${bounded}${/[+"]$/.exec(value.value)?.[0] ?? ''}`
  }
  return {
    ...value,
    value: adjusted,
    baseValue: value.baseValue ?? value.value,
    modifiers: [...new Set([...(value.modifiers ?? []), ...sources])],
  }
}

/** Its roll options then go on those weapons rather than the whole attack. */
const weaponScoped = (effect: CombatRuleEffect) =>
  Boolean(effect.weapon || effect.excludedWeapons || effect.requiresWeaponKeyword || effect.lacksWeaponKeyword)

type NamedWeaponProfile = Pick<Datasheet['profiles'][number], 'name' | 'equipmentName'>

/** Match a named mode exactly, or every mode of the linked piece when the rule names that piece. */
export function matchesWeaponName(name: string, profile: NamedWeaponProfile, profileOnly = false) {
  const wanted = weaponKey(name)
  return (
    wanted === weaponKey(profile.name) ||
    (!profileOnly && profile.equipmentName !== undefined && wanted === weaponKey(profile.equipmentName))
  )
}

export const reachesWeapon = (effect: CombatRuleEffect, profile: NamedWeaponProfile) =>
  (!effect.weapon || matchesWeaponName(effect.weapon, profile, effect.weaponProfileOnly)) &&
  !effect.excludedWeapons?.some((excluded) => matchesWeaponName(excluded, profile))

/** Where one of its members' active rules has it shoot so. */
export function snapShootingOf(attacker: {
  rules?: readonly ActiveCombatRule[]
  companions?: readonly { rules?: readonly ActiveCombatRule[] }[]
}) {
  const profiles = [attacker, ...(attacker.companions ?? [])].flatMap(({ rules = [] }) =>
    rules.flatMap(({ effects }) =>
      effects.flatMap(({ role, options }) =>
        role === 'attacker' && options?.snapShooting
          ? [{ snapShooting: options.snapShooting, snapShootingRange: options.snapShootingRange }]
          : [],
      ),
    ),
  )
  return profiles.toSorted((a, b) => a.snapShooting - b.snapShooting)[0]
}

export const STEALTH = /^stealth$/i

type CoverRule = Pick<ActiveCombatRule, 'name' | 'coreAbility'>

/**
 * The one fallback to names: cover that says no `coverFrom`, under a rule with no `coreAbility`, as a freeze or a release made before
 * either field, is Stealth's where the effect's label or the rule's name is, as every reader took it then.
 */
const namedStealth = (effect: CombatRuleEffect, rule: CoverRule) => STEALTH.test(effect.ability ?? '') || STEALTH.test(rule.name)

/** Whether the effect's cover is Stealth's, the unit's own or one a rule gives it, which [Ignores Cover] leaves in place (Core Rules 24.18). */
export function givesStealth(effect: CombatRuleEffect, rule: CoverRule) {
  if (!effect.options?.cover) return false
  const from = effect.coverFrom?.id ?? rule.coreAbility
  return from === undefined ? effect.coverFrom === undefined && namedStealth(effect, rule) : from === 'stealth'
}

export function combatRuleOptions(
  rules: readonly ActiveCombatRule[],
  role: CombatRuleEffect['role'],
  phase: CombatPhase,
  targetKeywords: readonly string[] = [],
): Partial<CombatOptions> {
  const result: Partial<CombatOptions> = {}
  for (const rule of rules)
    for (const effect of rule.effects) {
      if (effect.role !== role || !effect.phases.includes(phase) || !effect.options || effect.condition || weaponScoped(effect)) continue
      if (!answersAttacker(effect, targetKeywords)) continue
      // Every attack in a matchup has the one target, so a single-die re-roll for some targets holds for all of them or none.
      if (effect.targetKeywords || effect.excludedTargetKeywords) {
        if (effect.options.singleRerolls && matchesEffectTarget(effect, targetKeywords))
          result.singleRerolls = [...(result.singleRerolls ?? []), ...effect.options.singleRerolls]
        continue
      }
      if (effect.options.cover) {
        result.cover = true
        if (givesStealth(effect, rule)) result.stealth = true
      }
      for (const field of ['hitModifier', 'woundModifier'] as const) result[field] = (result[field] ?? 0) + (effect.options[field] ?? 0)
      result.positiveWoundModifier = (result.positiveWoundModifier ?? 0) + Math.max(0, effect.options.woundModifier ?? 0)
      result.psychicHitModifier = (result.psychicHitModifier ?? 0) + Math.max(0, effect.options.hitModifier ?? 0)
      for (const field of ['hitReroll', 'woundReroll'] as const) {
        const next = effect.options[field]
        if (next && rerollRank[next] > rerollRank[result[field] ?? 'none']) result[field] = next
      }
      if (effect.options.singleRerolls) result.singleRerolls = [...(result.singleRerolls ?? []), ...effect.options.singleRerolls]
      if (effect.options.targetableWithin)
        result.targetableWithin = Math.min(result.targetableWithin ?? Infinity, effect.options.targetableWithin)
    }
  return result
}

export function combatRuleDefences(
  target: CombatInput['target'],
  rules: readonly ActiveCombatRule[],
  phase: CombatPhase,
  attackRules: readonly ActiveCombatRule[] = [],
  /** Asked only of an effect limited to some models. */
  reaches: (effect: CombatRuleEffect, group: number) => boolean = () => true,
  /** Needed by an effect against some attackers alone. */
  attackerKeywords: readonly string[] = [],
  /** The defending member's place in an attached unit, which keeps a bearer's own uses apart from its namesake's. */
  member = 0,
): CombatInput['target'] {
  const answering = (effect: CombatRuleEffect) =>
    effect.role === 'defender' && effect.phases.includes(phase) && answersAttacker(effect, attackerKeywords)
  // The unit's defences hold for every weapon of the attack, so those against some weapons alone stay apart (`weaponDefences`).
  const defending = (effect: CombatRuleEffect) => answering(effect) && !weaponScoped(effect)
  const within = (where: (effect: CombatRuleEffect) => boolean) =>
    rules.map((rule) => ({ ...rule, effects: rule.effects.filter((effect) => defending(effect) && where(effect)) }))
  const everywhere = within((effect) => target.groups.every((_, at) => reaches(effect, at)))
  const attacks = [...new Map(attackRules.map((rule) => [combatTextKey(rule.name), rule])).values()]
    .flatMap((rule) => rule.effects)
    .filter((effect) => effect.role === 'attacker' && effect.phases.includes(phase))
  const printed = Object.fromEntries(UNIT_DEFENCES.map((field) => [field, target[field]])) as UnitDefences
  const unit = unitDefences(everywhere, printed)
  return {
    ...target,
    groups: target.groups.map((group, at) => {
      const own = within((effect) => reaches(effect, at))
      const effects = own.flatMap((rule) => rule.effects)
      const bestRoll = <T extends number | null | undefined>(initial: T) =>
        effects.reduce<number | T>(
          (roll, effect) => (effect.invulnerable === undefined ? roll : Math.min(roll ?? 7, effect.invulnerable)),
          initial,
        )
      const limited = effects.length > everywhere.flatMap((rule) => rule.effects).length
      const zeroDamage = zeroDamageOf(own, member)
      const weaponDefences = weaponDefencesOf(rules, (effect) => answering(effect) && reaches(effect, at))
      const woundsSet = effects.some((effect) => effect.unitStat?.kind === 'wounds' && effect.unitStat.set !== undefined)
      return {
        ...group,
        ...(limited ? unitDefences(own, { ...printed, ...definedOf(group) }) : {}),
        ...(zeroDamage.length ? { zeroDamage } : {}),
        ...(weaponDefences.length ? { weaponDefences } : {}),
        invulnerable: bestRoll(group.invulnerable),
        save: Math.max(
          2,
          Math.min(
            7,
            effects.reduce(
              (roll, effect) =>
                effect.improveSave ? Math.min(roll, Math.max(effect.improveSave.best, roll - effect.improveSave.by)) : roll,
              setSave(effects, group.save),
            ) + attacks.reduce((total, effect) => total + (effect.targetSaveModifier ?? 0), 0),
          ),
        ),
        toughness: Math.max(
          1,
          setStat(effects, 'toughness', group.toughness) +
            effects.reduce((total, effect) => total + (effect.toughness ?? 0), 0) +
            attacks.reduce((total, effect) => total + (effect.targetToughness ?? 0), 0),
        ),
        wounds: Math.max(
          1,
          setStat(effects, 'wounds', group.wounds) +
            effects.reduce((total, effect) => total + (effect.wounds ?? 0) + (woundsSet ? (effect.printedWounds ?? 0) : 0), 0),
        ),
      }
    }),
    ...unit,
    ...saveRerollOf(everywhere, target.saveReroll),
  }
}

/** What a defence against some weapons alone gives, where the calculation can hold it apart from the unit's own. */
function weaponDefenceOf(effect: CombatRuleEffect): Omit<CombatWeaponDefence, 'key'> | undefined {
  if (effect.role !== 'defender' || !weaponScoped(effect)) return undefined
  const given = WEAPON_DEFENCES.flatMap((field) => (effect[field] === undefined ? [] : [[field, effect[field]] as const]))
  return given.length ? Object.fromEntries(given) : undefined
}

/** Defences the joined models hold for themselves, which the attack's weapons meet though the led unit has none of their other effects. */
export const companionWeaponDefences = (companions: readonly { rules?: readonly ActiveCombatRule[] }[] = []): ActiveCombatRule[] =>
  companions.flatMap(({ rules = [] }) =>
    rules.flatMap((rule) => {
      const effects = rule.effects.flatMap((effect) => {
        const defence = weaponDefenceOf(effect)
        if (!defence) return []
        const { role, phases, weapon, excludedWeapons, requiresWeaponKeyword, lacksWeaponKeyword } = effect
        const { attackerKeywords, targetKeywords, excludedTargetKeywords } = effect
        return [
          {
            role,
            phases,
            weapon,
            excludedWeapons,
            requiresWeaponKeyword,
            lacksWeaponKeyword,
            attackerKeywords,
            targetKeywords,
            excludedTargetKeywords,
            ...defence,
          },
        ]
      })
      return effects.length ? [{ ...rule, effects }] : []
    }),
  )

/** Everything that decides which weapons the defence holds against, so equal keys hold against the same ones. */
const weaponDefenceKey = ({ weapon, excludedWeapons, requiresWeaponKeyword, lacksWeaponKeyword, ...effect }: CombatRuleEffect) =>
  JSON.stringify([
    weapon,
    excludedWeapons,
    requiresWeaponKeyword,
    lacksWeaponKeyword,
    effect.attackerKeywords,
    effect.targetKeywords,
    effect.excludedTargetKeywords,
  ])

const weaponDefencesOf = (rules: readonly ActiveCombatRule[], holds: (effect: CombatRuleEffect) => boolean): CombatWeaponDefence[] =>
  uniqueBy(rules, (rule) => combatChoiceRule(rule).ruleRecord ?? rule.name).flatMap((rule) =>
    rule.effects.flatMap((effect) => {
      const defence = holds(effect) && weaponDefenceOf(effect)
      return defence ? [{ key: weaponDefenceKey(effect), ...defence }] : []
    }),
  )

/**
 * Each rule's changes of an attack's Damage to 0. Groups the same rule covers name the same `use`, as do the members of an attached unit
 * that share it, so its count is spent once between them.
 */
function zeroDamageOf(rules: readonly ActiveCombatRule[], member: number): NonNullable<CombatTargetGroup['zeroDamage']> {
  const uses = rules.flatMap((rule) =>
    rule.effects.flatMap(({ zeroDamage, bearerOnly, modelKeywords, excludedModelKeywords, carries }) => {
      if (!zeroDamage) return []
      const limits = [zeroDamage.when, zeroDamage.per, modelKeywords, excludedModelKeywords, carries]
      const use = JSON.stringify([activeKey(rule), ...limits, ...(bearerOnly ? [member, rule.source] : [])])
      // VS Data marks a rule of "this model" so wherever the unit can hold other models, and each of its bearers has a use of its own.
      return [{ use, ...zeroDamage, ...(bearerOnly ? { perModel: true as const } : {}) }]
    }),
  )
  return uniqueBy(uses, ({ use }) => use)
}

/** The last effect setting it wins, before any addition. */
const setStat = (effects: readonly CombatRuleEffect[], kind: 'toughness' | 'wounds', printed: number) =>
  effects.reduce(
    (value, effect) => (effect.unitStat?.kind === kind && effect.unitStat.set !== undefined ? effect.unitStat.set : value),
    printed,
  )

/** A Save a rule sets replaces the printed one, even when it is worse; where several do, the best of them applies. */
const setSave = (effects: readonly CombatRuleEffect[], printed: number) => {
  const set = effects.flatMap((effect) => (effect.save === undefined ? [] : [effect.save]))
  return set.length ? Math.min(...set) : printed
}

function saveRerollOf(rules: readonly ActiveCombatRule[], printed: CombatInput['target']['saveReroll']) {
  const best = rules
    .flatMap((rule) => rule.effects)
    .reduce(
      (roll, effect) => (effect.saveReroll && rerollRank[effect.saveReroll] > rerollRank[roll] ? effect.saveReroll : roll),
      printed ?? 'none',
    )
  return best === 'none' ? {} : { saveReroll: best }
}

type UnitDefences = Pick<
  CombatInput['target'],
  'feelNoPain' | 'psychicFeelNoPain' | 'mortalFeelNoPain' | 'damageReduction' | 'damageDivisor'
>
const UNIT_DEFENCES = ['feelNoPain', 'psychicFeelNoPain', 'mortalFeelNoPain', 'damageReduction', 'damageDivisor'] as const
const WEAPON_DEFENCES = ['invulnerable', ...UNIT_DEFENCES] as const
/** Those a group sets for itself rather than taking the unit's. */
const definedOf = (group: CombatInput['target']['groups'][number]) =>
  Object.fromEntries(UNIT_DEFENCES.flatMap((field) => (group[field] === undefined ? [] : [[field, group[field]]]))) as UnitDefences

function unitDefences(rules: readonly ActiveCombatRule[], start: UnitDefences): UnitDefences {
  const effects = rules.flatMap((rule) => rule.effects)
  const bestRoll = <T extends number | null | undefined>(field: 'feelNoPain' | 'psychicFeelNoPain' | 'mortalFeelNoPain', initial: T) =>
    effects.reduce<number | T>((roll, effect) => (effect[field] === undefined ? roll : Math.min(roll ?? 7, effect[field])), initial)
  return {
    damageDivisor: effects.reduce((divisor, effect) => Math.max(divisor, effect.damageDivisor ?? 1), start.damageDivisor ?? 1),
    feelNoPain: bestRoll('feelNoPain', start.feelNoPain),
    psychicFeelNoPain: bestRoll('psychicFeelNoPain', start.psychicFeelNoPain),
    mortalFeelNoPain: bestRoll('mortalFeelNoPain', start.mortalFeelNoPain),
    damageReduction: [...new Map(rules.map((rule) => [rule.name, rule])).values()].reduce(
      (amount, rule) => amount + Math.max(0, ...rule.effects.map((effect) => effect.damageReduction ?? 0)),
      start.damageReduction ?? 0,
    ),
  }
}

/**
 * The target's keywords for an attacker's effect, the attacker's for a defender's, whose `attackerKeywords` hold only where the attacker
 * is known and matches.
 */
function matchesEffectTarget(effect: CombatRuleEffect, keywords: readonly string[]) {
  const held = keywords.map(combatTextKey)
  const matches = (phrase: string) => combatKeywordPhraseMatches(combatTextKey(phrase), held)
  return (
    (!effect.targetKeywords || effect.targetKeywords.some(matches)) &&
    !effect.excludedTargetKeywords?.some(matches) &&
    answersAttacker(effect, keywords)
  )
}

/** No keywords means the attacker is unknown. */
function answersAttacker(effect: CombatRuleEffect, attackerKeywords: readonly string[]) {
  if (effect.role !== 'defender' || !effect.attackerKeywords) return true
  const held = attackerKeywords.map(combatTextKey)
  return effect.attackerKeywords.some((phrase) => combatKeywordPhraseMatches(combatTextKey(phrase), held))
}

export const combatRuleSacrifices = (rules: readonly ActiveCombatRule[], phase: CombatPhase, targetKeywords: readonly string[]) =>
  rules
    .flatMap((rule) => rule.effects)
    .filter((effect) => effect.role === 'attacker' && effect.phases.includes(phase) && matchesEffectTarget(effect, targetKeywords))
    .reduce((total, effect) => total + (effect.mortalWounds?.sacrifice ?? 0), 0)

/**
 * Each names its `mortalPool`, which another member of an attached unit shares when it rolls the same effect; null for one each member
 * rolls for itself.
 */
export function combatRuleMortalSources(
  rules: readonly ActiveCombatRule[],
  phase: CombatPhase,
  targetKeywords: readonly string[],
  weapons: readonly { profile: NamedWeaponProfile; weapon?: { range?: number } | null }[],
  models: number,
  toughness: number | null = null,
) {
  return [...new Map(rules.map((rule) => [ruleApplicationKey(rule), rule])).values()].flatMap((rule) =>
    rule.effects.flatMap((effect) => {
      const mortals = effect.mortalWounds
      if (
        effect.role !== 'attacker' ||
        !effect.phases.includes(phase) ||
        !matchesEffectTarget(effect, targetKeywords) ||
        ((effect.weapon || effect.excludedWeapons) && !weapons.some(({ profile }) => reachesWeapon(effect, profile))) ||
        !mortals ||
        (mortals.perToughness && !toughness)
      )
        return []
      // Rolled for attacking the target, so only where one of the weapons it reaches attacks, as far as the farthest does.
      const reached = mortals.withAttacks ? weapons.filter(({ profile }) => reachesWeapon(effect, profile)) : []
      if (mortals.withAttacks && !reached.length) return []
      const range = Math.max(...reached.map(({ weapon }) => weapon?.range ?? Infinity))
      const ability = {
        ...mortals,
        rolls: mortals.perToughness ? toughness! : mortals.perModel ? (mortals.bearers ?? models) : mortals.rolls,
        ...(mortals.withAttacks && Number.isFinite(range) ? { range } : {}),
      }
      return [{ pool: mortalPool(rule, effect.weapon, mortals), ability }]
    }),
  )
}

const ruleApplicationKey = (rule: Pick<ActiveCombatRule, 'name' | 'vsDataId' | 'choiceRuleRecord' | 'customAbility'>) =>
  rule.customAbility ? activeKey(rule) : (combatChoiceRule(rule).ruleRecord ?? activeKey(rule))

function mortalPool(rule: ActiveCombatRule, weapon: string | undefined, mortals: NonNullable<CombatRuleEffect['mortalWounds']>) {
  const { timing, limit, psychic, sacrifice, perModel, withAttacks } = mortals
  const once = !perModel && !withAttacks
  // Every member holding the rule loses a model of its own for it (`combatRuleSacrifices`), so each rolls too.
  if (once && sacrifice) return null
  const outcomes = mortals.outcomes
    .map(({ min, max, damage }) => [min, max, damage.dice, damage.sides, damage.bonus])
    .toSorted(([left], [right]) => left! - right!)
  // Two units' own rules of one name, rolled once for each, are two rolls, while a rule one of them shares keeps its source.
  const source = once ? (rule.ownerPick ?? rule.source) : undefined
  return `${ruleApplicationKey(rule)}\0${JSON.stringify({ source, weapon: weapon && weaponKey(weapon), timing, limit, psychic, sacrifice, outcomes })}`
}

type RuledMember = { sheet: Datasheet; rules?: readonly ActiveCombatRule[] }

/** Keeps a rule's bearer-only effects to the member whose rule it is. */
export function withBearerEffects<Unit extends RuledMember & { companions?: readonly RuledMember[] }>(unit: Unit): Unit {
  if (!unit.companions?.length) return unit
  const names = new Set([unit, ...unit.companions].map((member) => member.sheet.name))
  const legacySharedBearer = (rule: ActiveCombatRule, sheet: Datasheet) =>
    rule.source && rule.source !== sheet.name && names.has(rule.source)
  const own = <Member extends RuledMember>(member: Member): Member => ({
    ...member,
    rules: member.rules?.map((rule) =>
      (rule.ownerPick === undefined ? legacySharedBearer(rule, member.sheet) : rule.sharedByMember) &&
      rule.effects.some((effect) => effect.bearerOnly)
        ? { ...rule, effects: rule.effects.filter((effect) => !effect.bearerOnly) }
        : rule,
    ),
  })
  return { ...own(unit), companions: unit.companions.map(own) }
}

type CarriedMember = RuledMember & { carriers: readonly CombatCarrier[] }
type SizedMember = CarriedMember & { models: number }

/** Undefined where it reaches all of them; a bearer-only effect of a rule wargear gives reaches the models holding that wargear. */
export function effectModels(
  effect: CombatRuleEffect,
  rule: Pick<ActiveCombatRule, 'heldBy'>,
  member: CarriedMember,
): ((carrier: CombatCarrier) => number) | undefined {
  const { heldBy } = rule
  const bearers = effect.bearerOnly && heldBy && member.carriers.some((carrier) => carrier.abilities?.[heldBy]) ? heldBy : undefined
  const carrying = effect.carries && carrierCarries(member.carriers, effect.carries)
  if (!effect.modelKeywords && !effect.excludedModelKeywords && !bearers && !carrying) return undefined
  const partial = new Set((member.sheet.modelKeywords ?? []).flatMap((group) => group.keywords).map(combatTextKey))
  const shared = member.sheet.keywords.map(combatTextKey).filter((keyword) => !partial.has(keyword))
  const own = (carrier: CombatCarrier) => [
    ...shared,
    ...[
      carrier.name,
      ...(carrier.keywords ?? []),
      ...(member.sheet.modelKeywords ?? []).flatMap((group) =>
        group.models.some((model) => combatTextKey(model) === combatTextKey(carrier.name)) ? group.keywords : [],
      ),
    ].map(combatTextKey),
  ]
  const matches = (selectors: readonly string[] | undefined, held: readonly string[]) =>
    selectors?.some((selector) => combatKeywordPhraseMatches(combatTextKey(selector), held))
  return (carrier) => {
    const held = own(carrier)
    if (effect.modelKeywords && !matches(effect.modelKeywords, held)) return 0
    if (matches(effect.excludedModelKeywords, held)) return 0
    if (carrying && !carrying(carrier)) return 0
    return bearers ? Math.min(carrier.models, carrier.abilities?.[bearers] ?? 0) : carrier.models
  }
}

/** None stands for the unit where it records no ownership. */
const fielding = (member: CarriedMember) => {
  const carriers = member.carriers.filter((carrier) => carrier.models > 0 && !carrier.unitWide)
  return carriers.length ? carriers : [{ name: member.sheet.name, models: 1, weapons: [] }]
}

/**
 * Keeps each effect limited to some models to those models' weapons: a weapon others carry too goes without, and mortal wounds rolled per
 * model count only those models.
 */
export function withModelAttacks<Member extends CarriedMember>(member: Member): Member {
  const carriers = fielding(member)
  const weapons = member.sheet.profiles.filter((profile) => weaponPhase(profile.type))
  const scoped = (effect: CombatRuleEffect, rule: ActiveCombatRule): CombatRuleEffect[] => {
    const models = effect.role === 'attacker' ? effectModels(effect, rule, member) : undefined
    if (!models) return [effect]
    const { modelKeywords: _modelKeywords, excludedModelKeywords: _excludedModelKeywords, carries: _carries, ...free } = effect
    const counts = carriers.map((carrier) => ({ carrier, reached: models(carrier) }))
    const total = counts.reduce((sum, { reached }) => sum + reached, 0)
    if (!total) return []
    if (counts.every(({ carrier, reached }) => reached === carrier.models)) return [free]
    if (free.mortalWounds && !free.weapon)
      return [{ ...free, mortalWounds: { ...free.mortalWounds, ...(free.mortalWounds.perModel ? { bearers: total } : {}) } }]
    const onlyReached = (scope: CombatRuleEffect) => {
      const same = weapons.filter((profile) => reachesWeapon(scope, profile))
      const bearers = counts.filter(({ carrier }) => same.some((profile) => carriedCount(carrier, profile) > 0))
      return bearers.length > 0 && bearers.every(({ carrier, reached }) => reached === carrier.models)
    }
    if (free.weapon) return onlyReached(free) ? [free] : []
    return uniqueBy(weapons, (profile) => weaponKey(profile.name)).flatMap((profile) => {
      const narrowed = { ...free, weapon: profile.name, weaponProfileOnly: true as const }
      return onlyReached(narrowed) ? [narrowed] : []
    })
  }
  return {
    ...member,
    rules: member.rules?.map((rule) => ({ ...rule, effects: rule.effects.flatMap((effect) => scoped(effect, rule)) })),
  }
}

/**
 * Scales effects made per so many models by the whole Attached unit; the simulator has no embarked units, so models counted only where
 * embarked count none.
 */
function withUnitSize<Member extends RuledMember>(member: Member, models: number): Member {
  if (!member.rules?.some((rule) => rule.effects.some((effect) => effect.characteristic?.per))) return member
  const scaled = (effect: CombatRuleEffect): CombatRuleEffect => {
    if (!effect.characteristic?.per) return effect
    const { per, ...characteristic } = effect.characteristic
    const times = per.in.includes('unit') ? Math.floor(models / per.models) : 0
    const { characteristic: _unscaled, ...rest } = effect
    return times && typeof characteristic.add === 'number'
      ? { ...rest, characteristic: { ...characteristic, add: characteristic.add * times, unitScaled: true } }
      : rest
  }
  return { ...member, rules: member.rules.map((rule) => ({ ...rule, effects: rule.effects.map(scaled) })) }
}

export function withMemberAttacks<Unit extends SizedMember & { companions?: readonly SizedMember[]; unitModels?: number }>(
  unit: Unit,
): Unit {
  const bearing = withBearerEffects(unit)
  const models = unit.unitModels ?? [bearing, ...(bearing.companions ?? [])].reduce((total, member) => total + member.models, 0)
  return {
    ...withModelAttacks(withUnitSize(bearing, models)),
    ...(bearing.companions ? { companions: bearing.companions.map((member) => withModelAttacks(withUnitSize(member, models))) } : {}),
  }
}

export function combatRuleWeapons(
  source: Datasheet,
  used: readonly { weapon: CombatWeapon | null; count: number; profile: NamedWeaponProfile & { id: string } }[],
  rules: readonly ActiveCombatRule[],
  role: CombatRuleEffect['role'],
  phase: CombatPhase,
  targetKeywords: readonly string[],
  scopedOptions = false,
): CombatWeapon[] {
  return used.flatMap(({ weapon, count, profile }) => {
    if (!weapon) return []
    const next = { ...weapon, count }
    const applies = (effect: CombatRuleEffect) =>
      effect.role === role && effect.phases.includes(phase) && matchesEffectTarget(effect, targetKeywords) && reachesWeapon(effect, profile)
    for (const rule of rules)
      for (const effect of rule.effects) {
        if (!applies(effect)) continue
        // Printed or given by another of the rules.
        const holds = (ability: string) => {
          const wanted = combatKeywordKind(ability)
          // A weapon with [ANTI-INFANTRY 4+] is an [ANTI] weapon whatever it attacks.
          const anyTarget = wanted === 'anti' && !combatKeyword(ability)
          const matches = (held: ReturnType<typeof combatKeyword>) =>
            Boolean(held && held.kind === wanted && (anyTarget || combatKeywordApplies(held, targetKeywords)))
          const original = source.profiles.find((candidate) => candidate.id === profile.id)
          const keywords = weaponKeywordOccurrences(
            original?.values.find((value) => datasheetCharacteristicKind(value.name) === 'keywords'),
          )
          const otherGrant = rules.some(
            (other) =>
              other.name !== rule.name &&
              other.effects.some(
                (grant) =>
                  applies(grant) &&
                  !grant.condition &&
                  !grant.requiresWeaponKeyword &&
                  !grant.lacksWeaponKeyword &&
                  grant.keyword &&
                  matches(combatKeyword(grant.keyword)),
              ),
          )
          return keywords.some(({ ability: keyword }) => matches(keyword)) || otherGrant
        }
        if (effect.requiresWeaponKeyword && !holds(effect.requiresWeaponKeyword)) continue
        if (effect.lacksWeaponKeyword && holds(effect.lacksWeaponKeyword)) continue
        if (weaponDefenceOf(effect)) next.meets = [...new Set([...(next.meets ?? []), weaponDefenceKey(effect)])]
        if (effect.damageReroll && next.damageReroll !== 'any') next.damageReroll = effect.damageReroll
        for (const field of ['criticalHit', 'criticalWound'] as const) {
          const threshold = effect[field]
          const requires = field === 'criticalHit' ? 'criticalHitRequiresSuccess' : 'criticalWoundRequiresSuccess'
          const destination = effect[requires] ? (field === 'criticalHit' ? 'successfulCriticalHit' : 'successfulCriticalWound') : field
          if (threshold !== undefined) next[destination] = Math.min(next[destination] ?? 6, threshold)
        }
        for (const field of ['ignoreHitModifiers', 'ignoreWoundModifiers', 'ignoreSkillModifiers'] as const)
          if (effect[field]) next[field] = true
        if (effect.allHitsCritical) next.allHitsCritical = true
        if (effect.unmodifiedSix) next.unmodifiedSix = effect.unmodifiedSix
        if (
          effect.condition === 'critical-wound' &&
          typeof effect.characteristic?.add === 'number' &&
          effect.characteristic.kind === 'armour-penetration'
        )
          next.criticalAp = (next.criticalAp ?? 0) + effect.characteristic.add
        if (effect.condition === 'stronger')
          next.strongerWoundModifier = (next.strongerWoundModifier ?? 0) + (effect.options?.woundModifier ?? 0)
        if (effect.condition === 'not-stronger')
          next.notStrongerWoundModifier = (next.notStrongerWoundModifier ?? 0) + (effect.options?.woundModifier ?? 0)
        if (effect.condition === 'double-strength')
          next.doubleStrengthWoundModifier = (next.doubleStrengthWoundModifier ?? 0) + (effect.options?.woundModifier ?? 0)
        if (effect.condition || (!scopedOptions && !weaponScoped(effect) && !effect.targetKeywords && !effect.excludedTargetKeywords))
          continue
        for (const field of ['hitModifier', 'woundModifier'] as const) next[field] = (next[field] ?? 0) + (effect.options?.[field] ?? 0)
        next.positiveHitModifier = (next.positiveHitModifier ?? 0) + Math.max(0, effect.options?.hitModifier ?? 0)
        next.positiveWoundModifier = (next.positiveWoundModifier ?? 0) + Math.max(0, effect.options?.woundModifier ?? 0)
        for (const field of ['hitReroll', 'woundReroll'] as const) {
          const value = effect.options?.[field]
          if (value && rerollRank[value] > rerollRank[next[field] ?? 'none']) next[field] = value
        }
      }
    return [next]
  })
}
