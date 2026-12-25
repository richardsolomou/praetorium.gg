import { splitWeaponKeywords } from './ruleReference'
import { uniqueBy } from './collections'
import { hasTextTokens } from './sourceText'
import { plainQuotes } from './text'
import { markedBullets, printedPhrasing, printedRule } from './combatPhrasing'
import type { Datasheet, DatasheetCharacteristicKind } from './datasheet'
import {
  COMBAT_PHASES,
  diceExpression,
  printedArmourPenetration,
  rerollRank,
  type CombatInput,
  type CombatOptions,
  type CombatWeapon,
  type CombatPhase,
  type DiceExpression,
} from './combat'
import {
  ACTIVATED_CONDITION,
  combatTextKey,
  compileCombatRule,
  isOrdersRule,
  labelledChoice,
  normalizeCombatText,
  ordersRecipient,
  ruleAnswers,
  ruleSection,
} from './combatRuleCompiler'
import { datasheetCharacteristicKind, weaponPhase } from './datasheetStructure'
import { carriedCount, carrierCarries, carriesNeeded, type CombatCarrier } from './combatLoadout'
import { combatKeyword, combatKeywordApplies, combatKeywordKind, combatKeywordPhraseMatches } from './combatKeywords'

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
   * The rule is one of the unit's own abilities, which a leader's leading ability stays once its scope is `attached`; a
   * rule placed without it is the unit's own where its scope is `unit`.
   */
  own?: true
  models?: number
  keywords?: readonly string[]
  /** The keywords only some of the unit's models have, which `keywords` also lists. */
  partialKeywords?: readonly string[]
  /**
   * The wargear, by VS Data ID, each line of the unit's models carries, where its VS pick fields them, an ID once for each
   * copy one model of the line carries: a choice that needs some (`CombatRuleChoice.carries`) holds only where one line
   * carries it all, as many of each as it asks for, and stays the player's where this is unknown.
   */
  carried?: readonly (readonly string[])[]
  /** What the rule's words decide for this placement, recorded where a token stands for them. */
  reading?: CombatReading
  /** The ability profile of the wargear whose holders the rule's bearer-only effects reach. */
  heldBy?: string
  /** The VS Data rule whose summary a rule without words of its own shows, as a Detachment's aura no card prints. */
  vsDataId?: string
  /**
   * The VS Data record an ability's summary shows, where the datasheet holding this copy holds it or VS Data froze it for
   * its profile there. Display alone: unlike `vsDataId`, no key of combat (`combatRuleKey`, `activeKey`) reads it.
   */
  summaryVsDataId?: string
  /**
   * The custom ability the rule is, by the member writing it and its place (`customAbilityRules`): a player's own, which
   * no namesake stands for, a printed rule or another member's ability of the same name.
   */
  customAbility?: string
  /**
   * VS Data has no reading of what the rule does yet: no record, or one without a combat block. A data gap, so where the
   * rule is not calculated an answer says the record is missing rather than that the simulator cannot model it. A combat
   * block VS Data holds back, because its format can't state what the rule does, is recorded, so it is no such gap.
   */
  unrecorded?: true
  /**
   * The other units of the list that bring the rule, set only for a battle's frozen projection
   * (`src/shared/frozenCombat.ts`), which leaves it out once none of them stands, as a live read leaves their units out.
   */
  sourcePicks?: number[]
  /** The options of the rule the battle recorded for the unit, which the simulator starts on (`withBattlePicks`). */
  battlePick?: BattlePick
}
/** Named options of one rule a unit has together, as a battle recorded them, with what they give it. */
export type BattlePick = { options: string[]; effects: CombatRuleEffect[] }
/** The choice of a rule standing for its `battlePick`, beside 0 for off and its own choices from 1. No link or saved matchup holds it. */
export const BATTLE_PICK = -1

/**
 * What a rule's words decide in combat for one placement: the compiled choices, or the choices
 * and default a rule the compiler cannot read falls back on, and the roles its words take.
 */
export type CombatReading = {
  compiled: { choices: CombatRuleChoice[]; defaultChoice: number } | null
  /** The compiled reading with the weapon abilities that change no roll, recorded where it differs, for a datasheet. */
  shown?: { choices: CombatRuleChoice[]; defaultChoice: number } | null
  legacy: CombatRuleChoice[]
  legacyDefault: number
  roles: CombatRuleEffect['role'][]
  /** How many of the choices, each a single option, a player applies together, as two Blessings of Khorne; else one. */
  picks?: number
  /** The summary Markdown of each of the rule's named options, by the option as its choices print it. */
  optionSummaries?: Record<string, string>
}
/** Whether choices name several options a player picks between, which a datasheet keeps track of though they may change no attack. */
export const namesOptions = (choices: readonly CombatRuleChoice[]) => new Set(choices.flatMap((choice) => choice.option ?? [])).size > 1

/** A rule's place in a roster that its words decide whether and how it applies within. */
export type CombatRuleJudge = {
  /** The unit's own datasheet ability, another unit's ability, a stratagem or detachment rule, or its faction's army rule. */
  origin: 'own' | 'support' | 'listed' | 'army'
  /** Whether this unit is led by an attached unit, or, for another unit's ability, whether that unit is attached. */
  attached?: boolean
  keywords: readonly string[]
  /** The keywords of the unit and the units attached to it, which a stratagem's target names. */
  unitKeywords: readonly string[]
  /**
   * The keywords of each unit in the roster that could be a stratagem's source, with the pick of each other unit where a
   * freeze marks what they bring (`CombatRule['sourcePicks']`).
   */
  supportKeywords: readonly { keywords: readonly string[]; pick?: number }[]
  /**
   * The keywords of the datasheet printing an army rule, where the unit reads its own copy. What the rule's target leaves
   * out is read by these alone, never by a unit attached to it: For the Greater Good leaves out the datasheets that don't
   * print it, as Aun'Shi's, and a Strike Team he leads prints its own.
   */
  printedOn?: readonly string[]
}
export type CombatRuleEffect = {
  role: 'attacker' | 'defender'
  phases: CombatPhase[]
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
  /** Weapons the effect leaves out, by name. */
  excludedWeapons?: string[]
  requiresWeaponKeyword?: string
  /** The effect applies only to weapons without this ability. */
  lacksWeaponKeyword?: string
  targetKeywords?: string[]
  excludedTargetKeywords?: string[]
  /** On a defender's effect: it holds only against attacks by models matching one of these, as "attacks made by DAEMON models". */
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
  /** Spends the phase's one change of a failed Hit or Wound roll to an unmodified 6. */
  unmodifiedSix?: 'hit' | 'wound'
  /** Only models matching one of these selectors, keywords or a model's name, make their attacks with the effect, or are defended by it. */
  modelKeywords?: string[]
  /** Models with any of these keywords make their attacks without the effect. */
  excludedModelKeywords?: string[]
  /**
   * Only models carrying this many of each piece of wargear, by VS Data ID, make their attacks with the effect, or are
   * defended by it, as the choice it is of needs (`CombatRuleChoice.carries`).
   */
  carries?: Record<string, number>
  invulnerable?: number
  save?: number
  /** Re-rolls the defender's saving throws: those of 1, or every failed one. */
  saveReroll?: 'ones' | 'failed'
  /** Improves the Save characteristic, never past `best`. */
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
      'hitModifier' | 'woundModifier' | 'hitReroll' | 'woundReroll' | 'cover' | 'singleRerolls' | 'snapShooting' | 'targetableWithin'
    >
  >
  feelNoPain?: number
  psychicFeelNoPain?: number
  mortalFeelNoPain?: number
  /**
   * Rolls repeat for each attacking model, or once per point of the attacker's highest Toughness; sacrifice is how many
   * of the attacker's own models the ability destroys before it attacks.
   */
  mortalWounds?: NonNullable<CombatInput['mortalWounds']>[number] & {
    perModel?: boolean
    perToughness?: boolean
    sacrifice?: number
    /** On a defender's effect: the unit whose attacks destroyed the rule's model suffers them (`combatRetaliations`). */
    onDestroyer?: true
  }
  /**
   * On a defender's effect: a destroyed model stays to attack, on this D6 result where the rule needs one, once its
   * attackers have finished or as its own unit fights (`combatRetaliations`).
   */
  afterDestroyed?: { min?: number; when: 'after-attacker' | 'with-unit' }
  damageReroll?: 'ones' | 'any'
  damageReduction?: number
  /**
   * A unit characteristic set, or one no roll reads changed, as a Move bonus, which only a datasheet shows; a set Toughness
   * or Wounds applies before `toughness` and `wounds` add to it.
   */
  unitStat?: { kind: 'movement' | 'leadership' | 'objective-control' | 'toughness' | 'wounds'; add?: number; set?: number }
  /** The named ability the effect gives the unit, as Stealth, which a datasheet lists beside what it changes. */
  ability?: string
  /** Options of the unit's other rules this makes active together, as an enhancement that makes two Doctrina Imperatives active. */
  activates?: string[]
  /** The effect is the bearer's alone: the attacks of the unit whose rule it is, or attacks on it, not those of a unit it leads. */
  bearerOnly?: true
}
export type CombatRuleChoice = {
  label: string
  effects: CombatRuleEffect[]
  /** The named option this choice is one of, as a Doctrina Imperative or a Battle Protocol, where it is not only a condition. */
  option?: string
  /** Whether the option picked is one for the whole army, as a Doctrina Imperative is, rather than one for each unit, as an Order is. */
  armyWide?: true
  /** The keyword the units a player selects gain, as Halo Override: only they have an army-wide option picked for it. */
  selected?: string
  /** The units the choice is for, by any of `keywords` and none of `excludedKeywords`, as Spear Thrust gives both only to MOUNTED. */
  units?: { keywords: string[]; excludedKeywords?: string[] }
  /** The wargear, by VS Data ID, a model of the unit carries all of for the choice to hold, as Thundercharge's two weapons. */
  carries?: string[]
  /** How many of a piece of `carries` that model needs where more than one, as Devoted to Pain's two macro-scalpels. */
  carriesCounts?: Record<string, number>
  /** A once-per-battle ability activated for one phase alone, as The Emperor's Shield: the simulator asks which (`usedIn`). */
  lasts?: 'phase'
}
/** A choice that lasts one `phase`, keeping in the other the effects it shares with the rule's choices that don't. */
export type UsedIn = { phase: CombatPhase; otherwise: CombatRuleEffect[] }
/** `source` names the unit whose ability it is, so a combined estimate can end it when that unit is destroyed (19.04). */
export type ActiveCombatRule = {
  name: string
  /** The VS Data record the rule is, which keeps it apart from a namesake that is another record or none. */
  vsDataId?: string
  customAbility?: string
  source?: string
  appliedAs?: readonly string[]
  heldBy?: string
  /** The rule is one of the unit's own abilities, a change of which the catalogue may credit to the unit's name (`combatRuleProfiles`). */
  own?: true
  /** The player switched on a rule that lets destroyed models answer their attackers, so it is always answered for. */
  switchedOn?: true
  effects: CombatRuleEffect[]
  /**
   * The one phase of a shoot-then-fight sequence the rule's choice holds in, where it lasts a phase, and the effects it
   * keeps in the other (`otherwise`); each phase alone keeps all its effects.
   */
  usedIn?: UsedIn
}

/**
 * Whether the catalogue already counts this rule in a characteristic, under its own name or one it credits the rule to,
 * however either spells its case or quotes, as a Storm Shield the catalogue credits as "Storm shield".
 */
export const combatRuleProjected = (rule: Pick<ActiveCombatRule, 'name' | 'appliedAs'>, modifiers: readonly string[] | undefined) => {
  const names = new Set([rule.name, ...(rule.appliedAs ?? [])].map(creditKey))
  return Boolean(modifiers?.some((source) => names.has(creditKey(source))))
}
const creditKey = (name: string) => plainQuotes(name).toLowerCase()

/**
 * A rule once by its source and name, and by its VS Data record where it is one: two Detachments' Stratagems of one
 * name and cost are two records, chosen apart.
 */
export const combatRuleKey = (rule: CombatRule) =>
  `${rule.source}:${rule.name}${rule.vsDataId ? `:${rule.vsDataId}` : ''}${rule.customAbility ? `#${rule.customAbility}` : ''}`
/**
 * A rule active once by its name, and by its VS Data record where it is one, so an active namesake, as a unit's own copy
 * of an army rule, never stands for the army's record of it. A custom ability is active once alone.
 */
const activeKey = (rule: Pick<ActiveCombatRule, 'name' | 'vsDataId' | 'customAbility'>) =>
  rule.customAbility ? `custom#${rule.customAbility}` : rule.vsDataId ? `${rule.name}:${rule.vsDataId}` : rule.name

export function activeCombatRules(rules: readonly CombatRule[], choices: Readonly<Record<string, number>>) {
  const chosen = rules.map((rule) => {
    const choice = choices[combatRuleKey(rule)] ?? combatRuleDefault(rule)
    return { rule, options: combatRuleChoices(rule), at: choice - 1, ...(choice === BATTLE_PICK ? { pick: rule.battlePick } : {}) }
  })
  const together = [
    ...new Set(
      chosen.flatMap(({ options, at }) => options[at]?.effects.flatMap((effect) => effect.activates ?? []) ?? []).map(combatTextKey),
    ),
  ]
  return [
    ...new Map(
      chosen.flatMap(({ rule, options, at, pick }) => {
        const missing = pick && together.filter((name) => !pick.options.some((option) => combatTextKey(option) === name))
        // The options another active rule keeps on join a battle's pick, as Adept of the Codex keeps Tactical Doctrine.
        const picked = pick && (missing?.length ? battlePickOf(rule, [...pick.options, ...missing]) : pick)
        const joined = together.length && !pick ? effectsTogether(options, at, together) : undefined
        const effects = picked?.effects ?? joined ?? options[at]?.effects
        const usedIn = options[at]?.usedIn
        return effects
          ? [
              [
                activeKey(rule),
                {
                  name: rule.name,
                  ...(rule.vsDataId ? { vsDataId: rule.vsDataId } : {}),
                  ...(rule.customAbility ? { customAbility: rule.customAbility } : {}),
                  source: rule.source,
                  appliedAs: rule.appliedAs,
                  heldBy: rule.heldBy,
                  ...((rule.own ?? rule.scope === 'unit') ? { own: true as const } : {}),
                  ...(effects.some(fightsBack) && !combatRuleDefault(rule) ? { switchedOn: true as const } : {}),
                  effects,
                  ...(usedIn ? { usedIn } : {}),
                },
              ] as const,
            ]
          : []
      }),
    ).values(),
  ]
}

/**
 * Every named option of a rule at once, each under the condition its chosen option states, or undefined where the rule
 * lacks one of them. The round's choice no longer matters once both Doctrina Imperatives are active for a unit.
 */
function effectsTogether(options: readonly CombatRuleChoice[], at: number, names: readonly string[]) {
  const parts = options.map((choice) => {
    const [head, ...condition] = choice.label.split(' · ')
    return { choice, head: combatTextKey(head!), condition: condition.join(' · ') }
  })
  const condition = parts[at] && names.includes(parts[at].head) ? parts[at].condition : ''
  const picked = names.map(
    (name) =>
      parts.find((part) => part.head === name && part.condition === condition) ??
      parts.find((part) => part.head === name && !part.condition),
  )
  return picked.every(Boolean) ? picked.flatMap((part) => part!.choice.effects) : undefined
}

/** A defence another attached member shares that the roster already counts in this unit's characteristics, so no estimate can remove it. */
export const combatRuleHasAppliedSharedDefence = (rule: CombatRule) => rule.scope === 'attached' && Boolean(rule.appliedDefences?.length)

/**
 * What a measurement did with a unit's rules: those it applied, those it left off with why (a stratagem, another
 * unit's ability or a condition), and those the simulator recognises but cannot model.
 */
export type CombatRuleRecord = { applied: string[]; off: string[]; unsupported: string[] }

/**
 * Whether a rule's reading changes no roll while what it shows a datasheet states what it gives: weapon abilities that
 * change no roll, characteristics no attack reads, or what a unit may do, as Combat Doctrines' [ASSAULT] and Advancing
 * before a charge. It acts outside the damage calculation, so nothing is left uncalculated; it stays among the unit's
 * rules, so a rule reading its state keeps its choices. Options that all show nothing, as Prototype Weapon System's
 * choice of Lethal or Sustained Hits, say nothing of what they give, so they stay uncalculated.
 */
const actsBesideDamage = ({ reading }: CombatRule) =>
  Boolean(
    reading?.compiled &&
    !reading.compiled.choices.length &&
    !reading.legacy.length &&
    reading.shown?.choices.some((choice) => choice.effects.length),
  )

/** Whether an effect is what a destroyed model does to its attackers, which `combatRetaliations` alone works out. */
export const fightsBack = (effect: CombatRuleEffect) =>
  effect.role === 'defender' && Boolean(effect.afterDestroyed || effect.mortalWounds?.onDestroyer)
/** Whether that is all a rule does, so an answer without its retaliation leaves the whole rule out. */
export const onlyFightsBack = (rule: CombatRule) => {
  const effects = combatRuleChoices(rule).flatMap((choice) => choice.effects)
  return effects.length > 0 && effects.every(fightsBack)
}

/**
 * Whether a rule does something for one of `roles` that the simulator recognises but cannot apply: nothing counts it in
 * the profile, and it offers no choice to apply.
 */
export const combatRuleNotCalculated = (rule: CombatRule, roles: readonly CombatRuleEffect['role'][]) =>
  !rule.included &&
  !rule.appliedDefences?.length &&
  !combatRuleChoices(rule).length &&
  !actsBesideDamage(rule) &&
  (ruleRoles(rule).some((role) => roles.includes(role)) ||
    // A token rule with no reading recorded does something unknown; a stratagem stays off anyway.
    (rule.scope !== 'stratagem' && !rule.reading && hasTextTokens(rule.description)))

/**
 * The record of a unit's rules, one list per member, measured with `choices`, as `combatRuleSelections` makes them, for a unit that attacks and
 * defends. A rule is applied where the measured unit's active rules carry it, as another rule's option can make it
 * active with nothing chosen, or where its profile already counts it.
 */
export function combatRuleRecord(members: readonly (readonly CombatRule[])[], choices: Readonly<Record<string, number>>): CombatRuleRecord {
  const applied = new Set<string>()
  const unsupported = new Set<string>()
  // Each name left off with its reason, so a name another member applies can be dropped.
  const off = new Map<string, string>()
  const rules = uniqueBy(members.flat(), combatRuleKey)
  // Each member's rules are active as the measured snapshot makes them, so two members' same-named rules both count.
  const active = new Map<string, CombatRuleEffect[]>()
  for (const member of members)
    for (const rule of activeCombatRules(member, choices))
      active.set(activeKey(rule), [...(active.get(activeKey(rule)) ?? []), ...rule.effects])
  for (const rule of rules) {
    const effects = active.get(activeKey(rule))
    const leaveOff = (why: string) => off.set(`${rule.name} (${why})`, rule.name)
    if (rule.included || rule.appliedDefences?.length || effects) applied.add(rule.name)
    else if (combatRuleChoices(rule).length) leaveOff(offBecause(rule))
    else if (combatRuleNotCalculated(rule, ['attacker', 'defender'])) unsupported.add(rule.name)
  }
  // A name one member's rule applies, as a bodyguard's profile counting it, is applied however a namesake fares.
  return {
    applied: [...applied],
    off: [...off].filter(([, name]) => !applied.has(name)).map(([entry]) => entry),
    unsupported: [...unsupported],
  }
}

const offBecause = (rule: CombatRule) =>
  rule.scope === 'stratagem' ? 'stratagem' : rule.scope === 'nearby' ? `from ${rule.source}` : 'conditional'

/** Each rule once by source, with the player's choice by rule id or its default, as the matchup applies it. */
export function combatRuleSelections(rules: readonly CombatRule[], selections: Readonly<Record<string, number>>) {
  const all = uniqueBy(rules, combatRuleKey)
  const choices = Object.fromEntries(all.map((rule) => [combatRuleKey(rule), selections[rule.id] ?? combatRuleDefault(rule)]))
  return {
    rules: all,
    choices,
    active: (subset: readonly CombatRule[]) => activeCombatRules(subset, choices),
    appliedDefenceSources: (subset: readonly CombatRule[]) => subset.filter(combatRuleHasAppliedSharedDefence).map((rule) => rule.source),
  }
}

/** The wounds a choice labelled "1–6 wounds remaining" holds for, as its range. */
export function woundsRemainingRange(label: string) {
  const range = /^(?:This model has )?(\d+)[-–](\d+) wounds remaining$/.exec(label)
  return range ? { min: Number(range[1]), max: Number(range[2]) } : null
}

/**
 * How each rule with a "1-6 wounds remaining" choice starts for a unit whose health a battle records. Only a lone model
 * has one wounds count to read, so a squad keeps the rule's default.
 */
export function combatDamageStateSelections(
  rules: readonly CombatRule[],
  { models, damage, wounds }: { models: number; damage: number; wounds?: number },
): Record<string, number> {
  if (!wounds || models !== 1) return {}
  const left = wounds - damage
  return Object.fromEntries(
    rules.flatMap((rule) => {
      const states = combatRuleChoices(rule).flatMap(({ label }, index) => {
        const range = woundsRemainingRange(label)
        return range ? [{ selection: index + 1, ...range }] : []
      })
      return states.length ? [[rule.id, states.find(({ min, max }) => left >= min && left <= max)?.selection ?? 0]] : []
    }),
  )
}

const weaponKey = (value: string) => combatTextKey(value).replace(/^the /, '')

/** False only when the source's explicit keyword restriction rules the unit out. */
export const combatRuleEligible = (description: string, keywords: readonly string[], recipient?: string) =>
  combatTargetAdmits(combatRuleTarget(description, recipient), keywords)

/**
 * The keywords a rule's words restrict it to: alternatives of keyword terms, and terms that rule a unit out.
 * Null where the words name no restriction.
 */
export type CombatTarget = { excluded: string[]; allowed: string[][] }

export function combatRuleTarget(description: string, recipient?: string): CombatTarget | null {
  description = description.replaceAll('^', '')
  const target = recipient ?? ruleSection(description, 'Target') ?? combatRuleRecipient(description)
  if (!target) return null
  const terms = (value: string) => {
    // Bold keywords either side of a slash, as **BOYZ**/**KOMMANDOS**, are one slashed list.
    const bold = [...value.replaceAll('**/**', '/').matchAll(/\*\*([^*]+)\*\*/g)].map((match) => match[1]!)
    return bold.length ? bold : [...value.matchAll(/\b[A-Z][A-Z0-9'’-]+(?:[ -][A-Z][A-Z0-9'’-]+)*\b/g)].map((match) => match[0])
  }
  const excluded = /\(excluding ([^)]+)\)/i.exec(target)
  return {
    excluded: excluded ? terms(excluded[1]!).flatMap(slashedKeywords) : [],
    allowed: target
      .replace(excluded?.[0] ?? '\0', '')
      .split(/\s+or\s+/i)
      .map(terms)
      .flatMap((alternative) =>
        alternative.reduce<string[][]>(
          (chosen, term) => chosen.flatMap((before) => slashedKeywords(term).map((one) => [...before, one])),
          [[]],
        ),
      )
      .filter((alternative) => alternative.length),
  }
}

/**
 * Each keyword a slashed list names. Whether the first one's leading words, as ADEPTUS ASTARTES in ADEPTUS ASTARTES
 * INFANTRY/MOUNTED, belong to the rest or end a keyword of their own, as BREAKA in BREAKA BOYZ/FLASH GITZ, the words
 * cannot say, so the rest are read both ways.
 */
function slashedKeywords(term: string) {
  const [first, ...rest] = term.split('/').map((part) => part.trim())
  const leading = first!.includes(' ') ? first!.slice(0, first!.lastIndexOf(' ') + 1) : ''
  return [first!, ...rest.flatMap((part) => (leading ? [part, leading + part] : [part]))]
}

/** Whether a target admits a unit with these keywords, what it leaves out read by `excludedBy` where that is not the whole unit. */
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

const compiledRule = (rule: CombatRule) => (rule.reading ? rule.reading.compiled : compileCombatRule(rule))
/** The roles a rule's words take, as recorded for its placement where a token stands for them. */
export const ruleRoles = (rule: CombatRule) => rule.reading?.roles ?? combatRuleRoles(rule.description)

// Which choices are named options matters only to a datasheet, so the simulator's choices leave it out. A rule whose
// player applies several options together has each combination after them as one choice, which a calculation applying
// one choice at a time can then apply. Combinations go up to every option, beyond the count VS Data records, as other
// rules let an army take more Blessings of Khorne than two; the larger ones come last, so a saved choice keeps its number.
// A choice that lasts one phase and reaches both, of a rule applying one choice at a time, is used in the fight under its
// own number, and in shooting as a choice after them all; one reaching a single phase is used there, as any choice is.
// Outside its phase it keeps what the rule's other choices also apply, as The Emperor's Shield keeps its -1 to be wounded
// once its 3+ invulnerable save is spent.
export const combatRuleChoices = (rule: CombatRule): { label: string; effects: CombatRuleEffect[]; usedIn?: UsedIn }[] => {
  const compiled = ruleChoices(rule, compiledRule(rule)).map(reachingCarriers)
  if (rule.reading?.picks) {
    const choices = compiled.map(({ label, effects }) => ({ label, effects }))
    return optionPicks(choices.length).map((picked) =>
      picked.length === 1
        ? choices[picked[0]!]!
        : {
            label: picked.map((at) => choices[at]!.label).join(' and '),
            effects: picked.flatMap((at) => choices[at]!.effects),
          },
    )
  }
  const splits = (choice: CombatRuleChoice) =>
    choice.lasts === 'phase' && COMBAT_PHASES.every((phase) => choice.effects.some((effect) => effect.phases.includes(phase)))
  if (!compiled.some(splits)) return compiled.map(({ label, effects }) => ({ label, effects }))
  const kept = new Set(compiled.flatMap((choice) => (splits(choice) ? [] : choice.effects.map((effect) => JSON.stringify(effect)))))
  const usedIn = ({ label, effects }: CombatRuleChoice, phase: CombatPhase) => ({
    label: usedInLabel(label, phase),
    effects,
    usedIn: { phase, otherwise: effects.filter((effect) => kept.has(JSON.stringify(effect))) },
  })
  return [
    ...compiled.map((choice) => (splits(choice) ? usedIn(choice, 'melee') : { label: choice.label, effects: choice.effects })),
    ...compiled.flatMap((choice) => (splits(choice) ? [usedIn(choice, 'ranged')] : [])),
  ]
}

/**
 * A rule as a shoot-then-fight sequence applies it: a choice used in one phase (`usedIn`) reaches that phase alone and keeps
 * only its `otherwise` effects in the other.
 */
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
/** A once-per-battle choice's label with the phase it is used in standing for its activation. */
const usedInLabel = (label: string, phase: CombatPhase) =>
  label.includes(ACTIVATED_CONDITION) ? label.replace(ACTIVATED_CONDITION, USED_IN[phase]) : `${label} · ${USED_IN[phase]}`

/**
 * The options each of a rule's `combatRuleChoices` applies, by their place among the first ones, for a rule whose player
 * applies several options together; null for any other.
 */
export const combatRuleOptionPicks = (rule: CombatRule) =>
  rule.reading?.picks ? optionPicks(ruleChoices(rule, compiledRule(rule)).length) : null

/** Each option alone, then every combination of two or more of them, the smaller first and each in their order. */
function optionPicks(count: number) {
  const picks = Array.from({ length: count }, (_, at) => [at])
  const extend = (size: number, from: number, picked: readonly number[]) => {
    if (picked.length === size) {
      picks.push([...picked])
      return
    }
    for (let at = from; at < count; at++) extend(size, at + 1, [...picked, at])
  }
  for (let size = 2; size <= count; size++) extend(size, 0, [])
  return picks
}

/**
 * The reading of one named option that holds for the unit with no condition left for the player to check, or undefined
 * where each states one. An option read more than one way for the unit, as a Doctrina Imperative is for BATTLELINE, gives
 * its fullest: its rule's extra part applies on top of the plain one.
 */
export function standingReading(rule: CombatRule, readings: readonly CombatRuleChoice[]): CombatRuleChoice | undefined {
  const holds = ({ label, option, units }: CombatRuleChoice) =>
    label.split(' · ').every((part) => !part.trim() || part === option || (units && rule.keywords && part.startsWith('For ')))
  return readings.filter(holds).toSorted((a, b) => b.effects.length - a.effects.length)[0]
}

/**
 * What these named options of a rule give a unit together, as its datasheet shows them, or null where none of them holds on
 * its own: one with a condition the battle doesn't record, as a charge or an afflicted target, stays the player's to
 * switch on.
 */
export function battlePickOf(rule: CombatRule, options: readonly string[]): BattlePick | null {
  const readings = shownRuleChoices(rule).map(reachingCarriers)
  const picked = options.flatMap((option) => {
    const named = readings.filter((choice) => choice.option && combatTextKey(choice.option) === combatTextKey(option))
    const read = standingReading(rule, named)
    return read ? [{ option, effects: read.effects }] : []
  })
  if (!picked.length) return null
  return { options: picked.map(({ option }) => option), effects: picked.flatMap(({ effects }) => effects) }
}

/** A unit's rules with the options a battle recorded for it, by rule name, as the choice each starts on (`battlePickOf`). */
export function withBattlePicks(
  rules: readonly CombatRule[],
  picks: Readonly<Record<string, readonly string[]>> | undefined,
): CombatRule[] {
  return rules.map((rule) => {
    const options = rule.scope === 'stratagem' ? undefined : picks?.[rule.name]
    const battlePick = options?.length ? battlePickOf(rule, options) : null
    return battlePick ? { ...rule, battlePick } : rule
  })
}

/**
 * A choice whose effects reach only the models carrying the wargear it needs (`effectModels`): its reading keeps it while
 * any of them does, as Devoted to Pain while one Talos carries two macro-scalpels.
 */
function reachingCarriers(choice: CombatRuleChoice): CombatRuleChoice {
  const carries = carriesNeeded(choice)
  return carries ? { ...choice, effects: choice.effects.map((effect) => ({ ...effect, carries })) } : choice
}

/** The choices with the weapon abilities that change no roll, as [ASSAULT], for a datasheet that shows all a rule gives. */
export const shownRuleChoices = (rule: CombatRule) =>
  ruleChoices(rule, rule.reading ? (rule.reading.shown ?? rule.reading.compiled) : compileCombatRule(rule, { shown: true }))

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
          (field) => !['role', 'phases', 'weapon', 'targetKeywords', 'excludedTargetKeywords', 'condition'].includes(field),
        )
          ? [next]
          : []
      }),
    }))
  if (rule.reading) return rule.reading.legacy
  const written = normalizeCombatText(ruleSection(rule.description, 'Effect') ?? rule.description)
  const aura = /^While a friendly (.+?) unit(?: \(excluding .+?\))? is within (\d+)" of (?:this model|the bearer), (.+)$/i.exec(written)
  const selectedAlly =
    /^Each time this model destroys an enemy unit, select one other friendly .+? unit within (\d+)" of (?:this model|it)\. Until the end of the phase, (.+)$/i.exec(
      written,
    )
  const text = aura?.[3] ?? selectedAlly?.[2] ?? written
  const range = aura && rule.scope === 'nearby' ? `Within ${aura[2]}"` : ''
  const phases = rule.phases?.length ? rule.phases : [...COMBAT_PHASES]
  if (
    rule.models !== 1 &&
    /(?:allocated to|equipped by) (?:this model|the bearer)|(?:this model|the bearer) (?:has|have) the Feel No Pain/i.test(text)
  )
    return []
  const attack = (effect: Omit<CombatRuleEffect, 'role' | 'phases'>, phase = phases): CombatRuleEffect => ({
    role: 'attacker',
    phases: phase,
    ...effect,
  })
  if (selectedAlly) {
    const selected = compileCombatRule({ ...rule, description: text })
    if (selected)
      return selected.choices.map((choice) => labelledChoice(`After ${rule.source} destroys a unit · Within ${selectedAlly[1]}"`, choice))
  }

  const conditionalGrant =
    /^Each time a model in that unit makes an attack, if that model has the (.+?) keyword or that enemy unit is the closest eligible target, that attack has the \[([^\]]+)\] ability\.?$/i.exec(
      text,
    )
  if (conditionalGrant && combatKeyword(conditionalGrant[2]!)) {
    const hasKeyword = rule.keywords && ruleAnswers(rule)(`is:${combatTextKey(conditionalGrant[1]!)}`)
    return [
      {
        label: [range, hasKeyword ? '' : 'Closest eligible target'].filter(Boolean).join(' · ') || 'Active',
        effects: [attack({ keyword: conditionalGrant[2]! })],
      },
    ]
  }

  const tokens =
    /^Once per battle for each .+? token this unit has, you can change the result of one Hit roll or one Wound roll made for a model in this unit(?: \(excluding (.+?) models\))? to an unmodified 6\.(?: Designer's Note: .*)?$/i.exec(
      text,
    )
  if (tokens) {
    const excluded = tokens[1] ? { excludedModelKeywords: tokens[1].split(/,\s*|\s+or\s+/i) } : {}
    return (['ranged', 'melee'] as const).flatMap((phase) =>
      (['hit', 'wound'] as const).map((roll) => ({
        label: `${phase === 'ranged' ? 'Shooting' : 'Melee'} ${roll} roll`,
        effects: [attack({ unmodifiedSix: roll, ...excluded }, [phase])],
      })),
    )
  }

  const markedTarget =
    /^If your Army Faction is .+?, at the start of your Command phase, select one unit from your opponent's army\. Until the start of your next Command phase, that enemy unit is your (.+?) target\. Each time a model with this ability makes an attack that targets your \1 target: ■ You can re-roll the Hit roll\.? ■ If (.+), add 1 to the Wound roll as well\.?$/i.exec(
      text,
    )
  if (markedTarget)
    return [
      { label: 'Against the selected target', effects: [attack({ options: { hitReroll: 'failed' } })] },
      { label: 'With the wound bonus', effects: [attack({ options: { hitReroll: 'failed', woundModifier: 1 } })] },
    ]

  const volley =
    /^In your Shooting phase, when this unit is selected to shoot, select up to one visible enemy unit\. While making those attacks, this unit's (.+) attacks that targeted that enemy unit have \+([1-9]) A\.?$/i.exec(
      text,
    )
  if (volley)
    return [
      {
        label: 'Against the selected target',
        effects: [attack({ weapon: volley[1], characteristic: { kind: 'attacks', add: Number(volley[2]) } }, ['ranged'])],
      },
    ]
  return []
}

/** A recipient must be granted an effect; proximity that only protects the source is not an aura. */
export function combatRuleRecipient(written: string) {
  const description = printedRule(written)
  return (
    /While a friendly ([\s\S]+?) is within \d+["“”] of (?:this model|this unit|the bearer),/i.exec(description)?.[1] ??
    /select (?:one|a) (?:other )?friendly ([\s\S]+?) within \d+["“”]/i.exec(description)?.[1] ??
    /select one ([^.;]+? unit) that was set up on the battlefield using the Deep Strike ability this turn/i.exec(description)?.[1] ??
    /weapons equipped by friendly ([^.,]+?) models/i.exec(description)?.[1] ??
    /each time a friendly ([^.,]+? model) makes/i.exec(description)?.[1] ??
    (/each time an attack targets either your [^,]+? unit, or a unit that is not [\s\S]+?visible to the attacking model because of/i.test(
      description,
    )
      ? 'a unit'
      : undefined)
  )
}

export function combatRuleRoles(description: string): CombatRuleEffect['role'][] {
  const text = normalizeCombatText((ruleSection(description, 'Effect') ?? description).split(/\*{0,3}Example:/i)[0]!)
  const offensiveTarget = /select [^.]*enemy|enemy unit hit by|that targets (?:a|an|the closest|your .+? target)/i.test(text)
  const attackingText = text.replace(/(?:until|after|just after) (?:an enemy|the attacking) unit [^.]*?(?:attacks|fought|shot), /gi, '')
  const attacking =
    /(?:a model (?:in|with)|this model|the bearer|this unit|model from your army)[^.;]*?makes? (?:a ranged |a melee |a psychic |a |an )attack|model from your army targets|weapons? equipped|(?:this|that|your) unit(?:'s)?[^.;]*?(?:attacks?[^.;]*?have|weapons? have)|(?:this unit['’]s|friendly (?:(?!attacking|enemy)[^.;])*?(?:units?|models)['’]s?) (?:ranged |melee |\[psychic\] )?(?:attacks|weapons)|(?:friendly [^.;]*?units?|unit from your army) (?:is|are) selected to (?:fight|shoot)|re-roll (?:one |the )?(?:hit|wound|damage) rolls?|change the result of one (?:hit|wound) roll|critical hit|lethal hits|sustained hits|devastating wounds|ignores cover|twin-linked|\+[1-9]\s*A\b/i.test(
      attackingText,
    )
  // Wording the compiler cannot read still names a roll or characteristic of the unit's own attacks, so it is reported rather than dropped.
  const ownAttacks = attackingText.replace(
    /[^.;]*?\b(?:is allocated to|saving throw|made against|the attacking (?:model|unit)|an enemy unit is within|targets? (?:(?:this|that|your|the bearer's) (?:unit|model)|the bearer|this model|a model in (?:this|that|your) unit|friendly|an? [^.;]*?unit from your army))[^.;]*/gi,
    '',
  )
  const attackTerms =
    /\b(?:hit|wound) rolls?\b|makes? an? psychic attack|\b(?:attacks|strength|armour penetration|damage|ballistic skill|weapon skill)(?: characteristics?)? of (?:[^.;]*?\bweapons\b|(?:the bearer's|this model's|this unit's|its) )|\+[1-9]\s*(?:WS|BS|S|AP|D)\b/i.test(
      ownAttacks,
    )
  // An attack the unit makes is not one made against it, unless it is aimed at this unit.
  const incoming = text.replace(
    /(?:a model|this model|the bearer|this unit|model from your army)[^.;]*?makes? (?:a ranged |a melee |a psychic |a |an )attack(?! (?:that )?targets? (?:(?:this|your|the bearer's) (?:unit|model)\b(?!['’]s)|the bearer\b))[^,.;]*/gi,
    '',
  )
  const defending =
    /(?:attack|attacks) (?:that )?(?:targets?|is allocated to|(?:is |are )?made against) (?:(?:this|that|your) (?:unit|model)|the bearer|a model)|saving throw|invulnerable|feel no pain|(?:has|have|add|improve)[^.;]*?(?:toughness|save characteristic|wounds characteristic)|damage characteristic of (?:that|the) attack|stealth|benefit of cover/i.test(
      incoming,
    )
  const enemyWeapons =
    /(?:weapons? equipped by|attacks? made by) (?:models in )?(?:that enemy|enemy|the attacking) unit|enemy unit [^.;]*?each time a model in that unit makes/i.test(
      text,
    )
  // A state other rules ask for, as both Doctrina Imperatives or being wholly within the Flow of Magic, can change how a unit attacks and is attacked.
  const activates = /\bare both active for\b|\b(?:it|this unit|that unit) is wholly within your army['’]s\b/i.test(text)
  const attacker =
    activates ||
    (offensiveTarget && (attacking || defending || /mortal wounds/i.test(text))) ||
    ((attacking || attackTerms) && !enemyWeapons)
  // Names the side's own units outright, so an offensive clause elsewhere in the rule cannot make it the enemy's.
  const ownDefending = /attacks? (?:that )?targets? (?:friendly|an? [^.;]*?unit from your army)/i.test(incoming)
  const defender = activates || enemyWeapons || ownDefending || (defending && !offensiveTarget)
  return [...(attacker ? ['attacker' as const] : []), ...(defender ? ['defender' as const] : [])]
}

/**
 * Core rule 19.04: what affects a unit or models in it reaches its whole attached unit. A trigger the unit rolls once, as for
 * a charge, must not, or each member would roll it. A combined estimate ends a defence from the bodyguards on the leader once
 * they are destroyed (`calculateCombatSequence`).
 */
const REACHES_ATTACHED_UNIT =
  /leading a unit|this model's unit|bearer's unit|(?:a model|models) in (?:this|that) unit|this unit's (?:(?:ranged|melee) )?attacks|equipped by this unit|\battacks? (?:that )?targets? this unit|\bthis unit has\b/i

/**
 * What judging a rule's place in a roster reads of its words: whether it issues Orders and to whom, which
 * units it reaches, and the keywords it restricts its recipients to.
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

export function combatJudgingOf(description: string): CombatJudging {
  if (isOrdersRule(description)) {
    const recipient = ordersRecipient(description)
    return { orders: { target: recipient ? combatRuleTarget(description, recipient) : null }, target: null }
  }
  const recipient = combatRuleRecipient(description)
  return {
    ...(/select (?:one|a) other friendly/i.test(description) ? { selectsOther: true as const } : {}),
    ...(/^While this model is leading a unit,/i.test(description) ? { leading: true as const } : {}),
    ...(REACHES_ATTACHED_UNIT.test(printedPhrasing(normalizeCombatText(markedBullets(description))))
      ? { reachesAttached: true as const }
      : {}),
    ...(recipient ? { recipient: true as const, recipientTarget: combatRuleTarget(description, recipient) } : {}),
    target: combatRuleTarget(description),
  }
}

/**
 * How a rule's words are read while judging it: from the words themselves, or from what was recorded of them
 * where a token stands for them, which gives each placement its reading or null where none was recorded.
 */
export type CombatText = { judging: CombatJudging; readingFor?: (rule: CombatRule) => CombatReading | null }

/** A rule as it applies to a unit, judged from its words in its place in the roster, or null when it takes no part. */
export function judgedCombatRule(
  rule: CombatRule,
  judge: CombatRuleJudge,
  text: CombatText = { judging: combatJudgingOf(rule.description) },
): CombatRule | null {
  const { judging } = text
  const read = (placed: CombatRule) => {
    const reading = text.readingFor?.(placed)
    return reading ? { ...placed, reading } : placed
  }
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
  // A stratagem whose target is another unit and whose eligible recipient this one is, as Solar Pulse's CRYPTEK target
  // reaches Immortals, holds while any unit it can target stands: marked with them where none is this unit itself.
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
  const compiled = compiledRule(rule)
  if (compiled) return compiled.defaultChoice
  if (rule.reading) return rule.reading.legacyDefault
  if (!combatRuleChoices(rule).length) return 0
  const text = normalizeCombatText(rule.description)
  return (rule.scope === 'attached' && /^While this model is leading a unit, /i.test(text)) ||
    (rule.scope === 'unit' &&
      (/^Each time (?:an attack is allocated to this model|a model in this unit makes (?:an|a ranged|a melee) attack), /i.test(text) ||
        (/^While a friendly /i.test(text) && combatRuleChoices(rule)[0]?.label === 'Active')))
    ? 1
    : 0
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
  // The catalogue credits a change the unit's own entry makes to the unit's name rather than the ability's, as Ezekiel's
  // Attacks credit Ezekiel for the Book of Salvation. Such a credit stands for no ability in particular, so the unit's own
  // rules read as already applied by it only as far as the printed change goes, and a second ability's bonus still applies.
  const unitCredited = (value: Characteristic | undefined): value is Characteristic & { baseValue: string } =>
    value?.baseValue !== undefined && Boolean(value.modifiers?.some((source) => creditKey(source) === creditKey(sheet.name)))
  return {
    ...sheet,
    profiles: sheet.profiles.map((profile) => {
      const phase = weaponPhase(profile.type)
      if (!phase) return profile
      let values = profile.values
      const weaponKinds = new Set(
        splitWeaponKeywords(profile.values.find((value) => datasheetCharacteristicKind(value.name) === 'keywords')?.value).map(
          (keyword) => combatKeyword(keyword)?.kind,
        ),
      )
      const adjustments = new Map<DatasheetCharacteristicKind, Adjustment>()
      const reaches = (effect: CombatRuleEffect, effectRole: CombatRuleEffect['role'], keywords: readonly string[]) =>
        effect.role === effectRole &&
        effect.phases.includes(phase) &&
        !effect.condition &&
        !(effect.requiresWeaponKeyword && !weaponKinds.has(combatKeywordKind(effect.requiresWeaponKeyword))) &&
        !(effect.lacksWeaponKeyword && weaponKinds.has(combatKeywordKind(effect.lacksWeaponKeyword))) &&
        matchesEffectTarget(effect, keywords) &&
        reachesWeapon(effect, profile.name)
      const originalOf = (kind: DatasheetCharacteristicKind) =>
        profile.values.find((value) => datasheetCharacteristicKind(value.name) === kind)
      // What is left of each characteristic's printed change for the unit's own rules to spend, once the rules the
      // catalogue credits by their own names take their share: a credit to the unit's name may share a change with them.
      const unitChange = new Map<DatasheetCharacteristicKind, number | undefined>()
      for (const { rule, role: effectRole, keywords } of scoped)
        for (const effect of rule.effects) {
          const added = plainAdd(effect.characteristic)
          if (added === undefined || effect.characteristic!.unitScaled || effectRole !== role || !reaches(effect, effectRole, keywords))
            continue
          const original = originalOf(effect.characteristic!.kind)
          if (!unitCredited(original) || !combatRuleProjected(rule, original.modifiers)) continue
          const kind = effect.characteristic!.kind
          const left = unitChange.has(kind) ? unitChange.get(kind) : printedChange(original)
          unitChange.set(kind, left === undefined ? undefined : left - added)
        }
      // Each credit to the unit's name stands for one rule, so it covers no more of the unit's own rules than it is listed,
      // even where a rule credited by its own name is switched off and leaves its share in the printed change.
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
      // A weapon keyword the catalogue adds under the unit's name, not printed before it, that holds the one the rule
      // grants: of its kind, limited to the same targets if to any, as a Lethal Hits for non-MONSTER/VEHICLE targets holds
      // only a grant the rule makes against those, and where both are numbered, as strong at the least as the grant at its most.
      const unitAddedKeyword = (rule: ActiveCombatRule, effect: CombatRuleEffect, printed: Characteristic | undefined) => {
        const keyword = effect.keyword!
        if (!rule.own || !unitCredited(printed)) return false
        const before = new Set(splitWeaponKeywords(printed.baseValue).map(combatTextKey))
        const granted = combatKeyword(keyword)
        const grantedTarget = granted?.target ?? effectTarget(effect)
        return splitWeaponKeywords(printed.value).some((value) => {
          if (combatKeywordKind(value) !== combatKeywordKind(keyword) || before.has(combatTextKey(value))) return false
          const held = combatKeyword(value)
          if (held?.target && !(grantedTarget && sameTarget(held.target, grantedTarget))) return false
          if (held?.critical !== undefined && granted?.critical !== undefined && held.critical > granted.critical) return false
          if (granted?.amount === undefined || held?.amount === undefined) return true
          return amountBounds(held.amount)[0] >= amountBounds(granted.amount)[1]
        })
      }
      const lost: { kind: string; source: string }[] = []
      for (const { rule, role: effectRole, keywords } of scoped)
        for (const effect of rule.effects) {
          if (!reaches(effect, effectRole, keywords)) continue
          const lostKind = effect.lostKeyword && combatKeywordKind(effect.lostKeyword)
          if (lostKind) lost.push({ kind: lostKind, source: rule.name })
          if (effect.characteristic) {
            const modifier = effect.characteristic
            const original = originalOf(modifier.kind)
            if (
              modifier.unitScaled ||
              effectRole !== role ||
              !(combatRuleProjected(rule, original?.modifiers) || spendsUnitCredit(rule, modifier))
            ) {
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
            const printed = profile.values.find((value) => datasheetCharacteristicKind(value.name) === 'keywords')
            const held = splitWeaponKeywords(existing?.value)
            // The catalogue may print a granted keyword in its own words, so one it credits to this rule counts by kind.
            if (
              effectRole === role &&
              ((combatRuleProjected(rule, printed?.modifiers) &&
                splitWeaponKeywords(printed?.value).some((value) => combatKeywordKind(value) === combatKeywordKind(keyword))) ||
                unitAddedKeyword(rule, effect, printed))
            )
              continue
            const numbered = combatKeyword(keyword)
            if (held.some((value) => combatTextKey(value) === combatTextKey(keyword))) continue
            if (numbered?.amount !== undefined && !numbered.target) {
              const [low, high] = amountBounds(numbered.amount)
              // One held for some targets alone never makes a grant for every target needless, but one it outdoes is gone.
              const previous = held.flatMap((value) => {
                const parsed = combatKeyword(value)
                return parsed?.kind === numbered.kind && parsed.amount !== undefined
                  ? [{ value, bounds: amountBounds(parsed.amount), targeted: Boolean(parsed.target) }]
                  : []
              })
              if (previous.some(({ bounds: [minimum], targeted }) => !targeted && minimum >= high)) continue
              for (const {
                value,
                bounds: [, maximum],
              } of previous)
                if (low >= maximum) held.splice(held.indexOf(value), 1)
            }
            const next = {
              name: existing?.name ?? 'Keywords',
              value: [...held, keyword].join(', '),
              baseValue: existing?.baseValue ?? existing?.value ?? '',
              modifiers: [...new Set([...(existing?.modifiers ?? []), rule.name])],
            }
            values = existing ? values.map((value) => (value === existing ? next : value)) : [...values, next]
          }
        }
      values = values.map((value) => {
        const kind = datasheetCharacteristicKind(value.name)
        if (kind === 'keywords' && lost.length) return withoutKeywords(value, lost)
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

/** The least and most a numbered weapon ability's amount can be, by which a stronger instance of it replaces a weaker one. */
function amountBounds(amount: number | DiceExpression): [number, number] {
  return typeof amount === 'number' ? [amount, amount] : [amount.dice + amount.bonus, amount.dice * amount.sides + amount.bonus]
}

type KeywordTarget = { keywords: readonly string[]; excluded: boolean }
/** The targets an effect alone limits itself to, as a weapon keyword's own targets are written, or undefined for any or both. */
function effectTarget({ targetKeywords, excludedTargetKeywords }: CombatRuleEffect): KeywordTarget | undefined {
  if (targetKeywords && !excludedTargetKeywords) return { keywords: targetKeywords, excluded: false }
  if (excludedTargetKeywords && !targetKeywords) return { keywords: excludedTargetKeywords, excluded: true }
  return undefined
}
const sameTarget = (left: KeywordTarget, right: KeywordTarget) => {
  const keys = (target: KeywordTarget) => [...new Set(target.keywords.map(combatTextKey))].toSorted((a, b) => a.localeCompare(b)).join('/')
  return left.excluded === right.excluded && keys(left) === keys(right)
}

/** A characteristic change that only adds a number to it, as a credit to the unit's name can stand for, or undefined. */
function plainAdd(modifier: CombatRuleEffect['characteristic']) {
  if (!modifier || typeof modifier.add !== 'number' || !modifier.add) return undefined
  return modifier.set === undefined && modifier.multiply === undefined && modifier.divide === undefined ? modifier.add : undefined
}

/** How far the catalogue moved a characteristic from its printed value, where both are plain numbers or rolls of the same dice. */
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

/** A weapon's keywords without the abilities its attacks lose, crediting the rules that remove them. */
function withoutKeywords(value: Characteristic, lost: readonly { kind: string; source: string }[]): Characteristic {
  const held = splitWeaponKeywords(value.value)
  const kept = held.filter((keyword) => !lost.some((loss) => loss.kind === combatKeywordKind(keyword)))
  if (kept.length === held.length) return value
  const sources = lost.filter((loss) => held.some((keyword) => combatKeywordKind(keyword) === loss.kind)).map((loss) => loss.source)
  return {
    ...value,
    value: kept.join(', ') || '-',
    baseValue: value.baseValue ?? value.value,
    modifiers: [...new Set([...(value.modifiers ?? []), ...sources])],
  }
}

/**
 * Attacks or Damage set, multiplied, divided rounding up, then with dice added, as one roll the simulator can make: dice
 * of one size with a bonus. A multiplied or divided roll of dice, or dice of two sizes, is no such roll, so it is written
 * in a form no weapon parses and the weapon is refused rather than approximated.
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

/**
 * A weapon characteristic set, multiplied, divided and with `add` and `dice` added to its printed value, its sources
 * recorded; a value it cannot apply to stays as it is.
 */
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

/** Whether an effect holds for some weapons alone, so its roll options go on those weapons rather than the whole attack. */
const weaponScoped = (effect: CombatRuleEffect) =>
  Boolean(effect.weapon || effect.excludedWeapons || effect.requiresWeaponKeyword || effect.lacksWeaponKeyword)

/** Whether an effect reaches the weapon of that name: the one it names, where it names one, and none it leaves out. */
export const reachesWeapon = (effect: CombatRuleEffect, name: string) =>
  (!effect.weapon || weaponKey(effect.weapon) === weaponKey(name)) &&
  !effect.excludedWeapons?.some((excluded) => weaponKey(excluded) === weaponKey(name))

/** The unmodified Hit roll an attacking unit's Snap Shooting hits on, where one of its members' active rules has it shoot so. */
export function snapShootingRoll(attacker: {
  rules?: readonly ActiveCombatRule[]
  companions?: readonly { rules?: readonly ActiveCombatRule[] }[]
}) {
  const rolls = [attacker, ...(attacker.companions ?? [])].flatMap(({ rules = [] }) =>
    rules.flatMap(({ effects }) => effects.flatMap((effect) => (effect.role === 'attacker' ? (effect.options?.snapShooting ?? []) : []))),
  )
  return rolls.length ? Math.min(...rolls) : undefined
}

export const STEALTH = /^stealth$/i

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
        // Stealth, the unit's own or one a rule gives it, is cover that [Ignores Cover] leaves in place (Core Rules 24.18).
        if (STEALTH.test(effect.ability ?? '') || STEALTH.test(rule.name)) result.stealth = true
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
  /** Whether an effect limited to some models reaches a group, which every other effect does. */
  reaches: (effect: CombatRuleEffect, group: number) => boolean = () => true,
  /** The attacking unit's keywords, which an effect against some attackers alone needs to hold. */
  attackerKeywords: readonly string[] = [],
): CombatInput['target'] {
  // A defence against some weapons alone, as a 4+ invulnerable save against Psychic attacks, is left out: the unit's
  // defences hold for every weapon of the attack, which may carry none of those.
  const defending = (effect: CombatRuleEffect) =>
    effect.role === 'defender' &&
    effect.phases.includes(phase) &&
    answersAttacker(effect, attackerKeywords) &&
    !effect.requiresWeaponKeyword &&
    !effect.lacksWeaponKeyword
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
      const woundsSet = effects.some((effect) => effect.unitStat?.kind === 'wounds' && effect.unitStat.set !== undefined)
      return {
        ...group,
        ...(limited ? unitDefences(own, { ...printed, ...definedOf(group) }) : {}),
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

/** A unit characteristic as the last effect setting it leaves it, before any addition. */
const setStat = (effects: readonly CombatRuleEffect[], kind: 'toughness' | 'wounds', printed: number) =>
  effects.reduce(
    (value, effect) => (effect.unitStat?.kind === kind && effect.unitStat.set !== undefined ? effect.unitStat.set : value),
    printed,
  )

/**
 * A Save characteristic a rule sets replaces the printed one, even when it is worse, as a 5+ set on a 3+ model. Where
 * several rules set it, the defender applies the best of them.
 */
const setSave = (effects: readonly CombatRuleEffect[], printed: number) => {
  const set = effects.flatMap((effect) => (effect.save === undefined ? [] : [effect.save]))
  return set.length ? Math.min(...set) : printed
}

/** The best re-roll of saving throws the unit's rules give it. */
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
/** The defences a group sets for itself rather than taking the unit's. */
const definedOf = (group: CombatInput['target']['groups'][number]) =>
  Object.fromEntries(UNIT_DEFENCES.flatMap((field) => (group[field] === undefined ? [] : [[field, group[field]]]))) as UnitDefences

/** The defences of a whole allocation group or unit that its rules' defending effects improve. */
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
 * Whether an effect holds against the opposing unit's keywords: the target's for an attacker's effect, the attacker's for
 * a defender's, whose `attackerKeywords` then hold only where the attacker is known and matches.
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

/** Whether a defender's effect limited to some attackers holds against an attacker with these keywords; none is unknown. */
export function answersAttacker(effect: CombatRuleEffect, attackerKeywords: readonly string[]) {
  if (effect.role !== 'defender' || !effect.attackerKeywords) return true
  const held = attackerKeywords.map(combatTextKey)
  return effect.attackerKeywords.some((phrase) => combatKeywordPhraseMatches(combatTextKey(phrase), held))
}

/** How many of its own models the attacker destroys for its abilities before attacking the target in a phase. */
export const combatRuleSacrifices = (rules: readonly ActiveCombatRule[], phase: CombatPhase, targetKeywords: readonly string[]) =>
  rules
    .flatMap((rule) => rule.effects)
    .filter((effect) => effect.role === 'attacker' && effect.phases.includes(phase) && matchesEffectTarget(effect, targetKeywords))
    .reduce((total, effect) => total + (effect.mortalWounds?.sacrifice ?? 0), 0)

export function combatRuleMortals(...args: Parameters<typeof combatRuleMortalSources>) {
  return combatRuleMortalSources(...args).map(({ ability }) => ability)
}

/**
 * Each separate mortal wound ability the rules give an attack. A per-model one, or one rolled for attacking the target,
 * also names its pool: the rule, the weapon it needs and its terms, which another member of an attached unit shares when it
 * rolls the same effect.
 */
export function combatRuleMortalSources(
  rules: readonly ActiveCombatRule[],
  phase: CombatPhase,
  targetKeywords: readonly string[],
  weapons: readonly { profile: { name: string }; weapon?: { range?: number } | null }[],
  models: number,
  toughness: number | null = null,
) {
  return [...new Map(rules.map((rule) => [rule.name, rule])).values()].flatMap((rule) =>
    rule.effects.flatMap((effect) => {
      const mortals = effect.mortalWounds
      if (
        effect.role !== 'attacker' ||
        !effect.phases.includes(phase) ||
        !matchesEffectTarget(effect, targetKeywords) ||
        ((effect.weapon || effect.excludedWeapons) && !weapons.some(({ profile }) => reachesWeapon(effect, profile.name))) ||
        !mortals ||
        (mortals.perToughness && !toughness)
      )
        return []
      // Rolled for attacking the target, so only where one of the weapons it reaches attacks, as far as the farthest does.
      const reached = mortals.withAttacks ? weapons.filter(({ profile }) => reachesWeapon(effect, profile.name)) : []
      if (mortals.withAttacks && !reached.length) return []
      const range = Math.max(...reached.map(({ weapon }) => weapon?.range ?? Infinity))
      const ability = {
        ...mortals,
        rolls: mortals.perToughness ? toughness! : mortals.perModel ? models : mortals.rolls,
        ...(mortals.withAttacks && Number.isFinite(range) ? { range } : {}),
      }
      return [{ pool: mortals.perModel || mortals.withAttacks ? mortalPool(rule.name, effect.weapon, mortals) : null, ability }]
    }),
  )
}

/** The rule, the weapon it needs as weapon matching reads it, and the terms of a per-model mortal wound effect. */
function mortalPool(rule: string, weapon: string | undefined, mortals: NonNullable<CombatRuleEffect['mortalWounds']>) {
  const { timing, limit, psychic, sacrifice } = mortals
  const outcomes = mortals.outcomes
    .map(({ min, max, damage }) => [min, max, damage.dice, damage.sides, damage.bonus])
    .toSorted(([left], [right]) => left! - right!)
  return `${rule}\0${JSON.stringify({ weapon: weapon && weaponKey(weapon), timing, limit, psychic, sacrifice, outcomes })}`
}

type RuledMember = { sheet: Datasheet; rules?: readonly ActiveCombatRule[] }

/** An attached unit whose members keep a rule's bearer-only effects to the member whose rule it is. */
export function withBearerEffects<Unit extends RuledMember & { companions?: readonly RuledMember[] }>(unit: Unit): Unit {
  if (!unit.companions?.length) return unit
  const names = new Set([unit, ...unit.companions].map((member) => member.sheet.name))
  const own = <Member extends RuledMember>(member: Member): Member => ({
    ...member,
    rules: member.rules?.map((rule) =>
      rule.source && rule.source !== member.sheet.name && names.has(rule.source) && rule.effects.some((effect) => effect.bearerOnly)
        ? { ...rule, effects: rule.effects.filter((effect) => !effect.bearerOnly) }
        : rule,
    ),
  })
  return { ...own(unit), companions: unit.companions.map(own) }
}

type CarriedMember = RuledMember & { carriers: readonly CombatCarrier[] }
type SizedMember = CarriedMember & { models: number }

/**
 * How many of a carrier's models an effect reaches, or undefined where it reaches all of them: models matching one of its
 * `modelKeywords` and none of its `excludedModelKeywords`, by the unit's keywords every model has, their own or their
 * name, models carrying the wargear it `carries`, and for a bearer-only effect of a rule wargear gives some of the
 * models, the models holding it.
 */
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

/** The carriers that field models, with none standing for the unit where it records no ownership. */
const fielding = (member: CarriedMember) => {
  const carriers = member.carriers.filter((carrier) => carrier.models > 0 && !carrier.unitWide)
  return carriers.length ? carriers : [{ name: member.sheet.name, models: 1, weapons: [] }]
}

/**
 * A member whose attacks keep each effect limited to some of its models to those models' weapons: a weapon only those
 * models carry takes it, one others carry too goes without, and mortal wounds rolled per model count only those models.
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
      return [{ ...free, mortalWounds: { ...free.mortalWounds, ...(free.mortalWounds.perModel ? { rolls: total, perModel: false } : {}) } }]
    const onlyReached = (name: string) => {
      const same = weapons.filter((profile) => weaponKey(profile.name) === weaponKey(name))
      const bearers = counts.filter(({ carrier }) => same.some((profile) => carriedCount(carrier, profile) > 0))
      return bearers.length > 0 && bearers.every(({ carrier, reached }) => reached === carrier.models)
    }
    if (free.weapon) return onlyReached(free.weapon) ? [free] : []
    return uniqueBy(weapons, (profile) => weaponKey(profile.name)).flatMap((profile) =>
      reachesWeapon(free, profile.name) && onlyReached(profile.name) ? [{ ...free, weapon: profile.name }] : [],
    )
  }
  return {
    ...member,
    rules: member.rules?.map((rule) => ({ ...rule, effects: rule.effects.flatMap((effect) => scoped(effect, rule)) })),
  }
}

/**
 * A member whose attacker effects scaled by the unit's size, as +1 Strength for every 5 models in the unit, hold as many
 * times as the attacking unit's models allow, an Attached unit's every model counted. The simulator has no embarked
 * units, so models counted only where embarked count none.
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

/** A unit whose members' attacks keep bearer-only effects and effects limited to some models to those models. */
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
  used: readonly { weapon: CombatWeapon | null; count: number; profile: { id: string; name: string } }[],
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
      effect.role === role &&
      effect.phases.includes(phase) &&
      matchesEffectTarget(effect, targetKeywords) &&
      reachesWeapon(effect, profile.name)
    for (const rule of rules)
      for (const effect of rule.effects) {
        if (!applies(effect)) continue
        // Whether the weapon has an ability, printed or given by another of the rules.
        const holds = (ability: string) => {
          const matches = (keyword: string) => {
            const held = combatKeyword(keyword)
            const wanted = combatKeyword(ability)
            return Boolean(held && wanted && held.kind === wanted.kind && combatKeywordApplies(held, targetKeywords))
          }
          const original = source.profiles.find((candidate) => candidate.id === profile.id)
          const keywords = splitWeaponKeywords(
            original?.values.find((value) => datasheetCharacteristicKind(value.name) === 'keywords')?.value,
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
                  matches(grant.keyword),
              ),
          )
          return keywords.some(matches) || otherGrant
        }
        if (effect.requiresWeaponKeyword && !holds(effect.requiresWeaponKeyword)) continue
        if (effect.lacksWeaponKeyword && holds(effect.lacksWeaponKeyword)) continue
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
