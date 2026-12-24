import { uniqueBy } from './collections'
import { combatTextKey, LEADING_CONDITION, UNSTATED_CONDITION, unshouted } from './combatRuleCompiler'
import {
  type ActiveCombatRule,
  adjustedCharacteristic,
  type CombatRule,
  type CombatRuleChoice,
  combatRuleDefault,
  combatRuleProfiles,
  shownRuleChoices,
  standingReading,
  woundsRemainingRange,
} from './combatRules'
import type { StratagemLimit } from './battle'
import type { CombatOptions } from './combat'
import type { Datasheet, DatasheetCharacteristicKind } from './datasheet'
import { datasheetCharacteristicKind, datasheetProfileKind } from './datasheetStructure'
import type { ReminderTiming } from './reminders'

/**
 * A rule whose option a player picks during the battle, as an army's Doctrina Imperative or a unit's Battle Protocol, or
 * one switch for a rule that holds only while its condition is met, as being within range of a friendly model.
 */
export type BattleChoice = {
  rule: CombatRule
  /**
   * `summary` is the option's own summary Markdown, where VS Data writes one; `condition`, a switch's condition where its
   * reading names it whole; `name`, what an option VS Data names only by its place, as Option 1, does, which the player
   * reads in place of its label, the pick's saved name. `combines` marks an option another rule makes of several
   * together, as "Both · Transcendent Cogitation", by that rule's name.
   */
  options: {
    label: string
    effects: ActiveCombatRule['effects']
    summary?: string
    condition?: string
    name?: string
    combines?: string
  }[]
  /** One pick for the whole army, as a Doctrina Imperative; otherwise each unit has its own, as an Order. */
  armyWide: boolean
  /** The keyword a unit gains when the player selects it, as Halo Override; only selected units have the army's pick. */
  selected?: string
  /**
   * The options another of the unit's rules always keeps active, together as Cognitive Reinforcement does or one alone as
   * Adept of the Codex does, and that rule.
   */
  together?: { labels: string[]; source: string }
  /** How many options the unit can be in at once: one, or more where other rules allow it, as some officers and Warrior Elite do for Orders. */
  limit: number
  /** An option the unit is also in whenever it is in another, as Take Cover! is for a unit some officers lead. */
  also?: string
}

/**
 * What one of a unit's rules allows a choice it is in, named by the plural its options go by, as Orders: a higher limit,
 * as some officers give, more options on top of it, as Warrior Elite gives, or an option that comes with any other.
 */
type Allowance = { options: string } & ({ limit: number } | { extra: number } | { also: string })
/** An allowance as one text states it, `leading` where it holds only while the unit leads another. */
export type StatedAllowance = Allowance & { leading?: true }
/** An allowance with the rules it widens, by name: those whose facts say they offer its options. */
export type BattleChoiceAllowance = Allowance & { rules: string[] }

/** How long a pick of a rule's options holds, as VS Data's `options` records it. */
export type ChoiceLasts = 'phase' | 'battle-round' | 'next-own-turn' | 'next-own-command-phase' | 'battle' | 'until-completed'
/**
 * A moment a new pick of a rule's options opens: a moment of the battle, only in the battle rounds `rounds` names where
 * it does, or one before the first battle round.
 */
export type ChoiceMoment = (ReminderTiming & { rounds?: number[] }) | { moment: 'battle-formations' | 'battle-start' }
/**
 * How an army picks a rule's options: `choose` at most at one moment, or `roll` dice instead, a new pick opening at each
 * moment `at` names, freely or once per battle each, and how long a pick holds. `stacks` where each new pick joins the
 * earlier ones rather than taking their place; `starts`, the options active from the start.
 */
export type ChoiceSelection = {
  choose: number
  roll?: { count: number; spends: boolean; duplicates: 'rerolled' | 'no-effect' }
  at: ChoiceMoment[]
  repeat: 'free' | 'once-per-battle'
  lasts: ChoiceLasts
  stacks?: true
  starts?: string[]
  parts?: ChoicePart[]
}
/**
 * One part of a pick made of parts, as Code Chivalric's Oath is a Deed and a Quality: its own options, `choose` of them or
 * `roll` dice instead, holding as long as `lasts` says. Nothing limits a part on its own yet: the pick authority reads the
 * selection around the parts, which never limits more than they do (`choiceSelectionOf` in vsDataEffects).
 */
export type ChoicePart = { name: string; options: string[]; choose: number; roll?: ChoiceSelection['roll']; lasts: ChoiceLasts }
/**
 * Spent options of another rule, by name, the army may pick again: any of them, or only `options`, `count` times between
 * them, while its army has a unit matching `whileArmyHas`, as Mastered Doctrines needs Marneus Calgar.
 */
export type ChoiceExtraUse = { rule: string; options?: string[]; count: number; whileArmyHas?: string[] }
/**
 * A rule's own pick of another rule's options, named as the other rule is: for the rule's own unit, with any unit its
 * bearer leads, one friendly unit it selects, a Stratagem's target, every unit matching `recipientKeywords`, or the army.
 * The rest says how the pick sits beside the army's, which options it may take, and how often and how long it holds.
 */
export type ChoicePick = {
  rule: string
  to: 'unit' | 'selected-friendly' | 'target' | 'units' | 'army'
  recipientKeywords?: string[]
  with?: 'adds' | 'replaces'
  options?: string[]
  all?: true
  notArmyPick?: true
  rolled?: true
  copies?: { ability: string; keywords?: string[] }
  limit?: 'once-per-turn' | 'once-per-round' | 'once-per-battle'
  lasts?: ChoiceLasts
}
/** A rule's selection in place of another rule's, by name, as Manifold Maladies gives Nurgle's Gift a new pick each round. */
export type ChoiceOverride = { rule: string; selection: ChoiceSelection }
/** The only options of another rule, by name, that units matching `units` can ever have, as the Death Company's. */
export type ChoiceRestriction = { rule: string; only: string[]; units: string[] }
/** A pick as a unit holds it, with the ability or Enhancement that gives it, as Strategic Acumen. */
export type BattleChoicePick = ChoicePick & { source: string }
/** A pick a Stratagem gives its target, named by the Stratagem (`source`), with its battle key and how often it may be used. */
export type StratagemChoicePick = BattleChoicePick & { stratagem: string; stratagemLimit: StratagemLimit }

/** The allowances these texts state for the unit's choices; a leader's only while `attached`. */
export const allowancesWhile = (stated: readonly StatedAllowance[], attached: boolean): Allowance[] =>
  stated.flatMap(({ leading, ...allowance }) => (leading && !attached ? [] : [allowance]))

type Effect = ActiveCombatRule['effects'][number]
const unconditional = (effect: Effect) =>
  !effect.condition && !effect.targetKeywords && !effect.excludedTargetKeywords && !effect.attackerKeywords

/**
 * Each rule with two or more named options a unit can be in, every option once under its own name, and each rule off
 * until its condition is met as one switch. An option's condition, as being near a Battleline unit, is the player's to
 * check, so each option is read without it where its words allow (`standingReading`).
 */
export function battleChoices(rules: readonly CombatRule[], allowances: readonly BattleChoiceAllowance[] = []): BattleChoice[] {
  const shown = new Map(rules.map((rule) => [rule, shownRuleChoices(rule)]))
  // A rule that makes options of another active together: always where it is on by default, otherwise when its condition is met.
  const activators = rules.flatMap((rule) =>
    shown.get(rule)!.flatMap((choice, at) => {
      const names = choice.effects.flatMap((effect) => effect.activates ?? []).map(combatTextKey)
      return names.length ? [{ source: rule.name, names, always: combatRuleDefault(rule) === at + 1 }] : []
    }),
  )
  return uniqueBy(
    rules.filter((rule) => rule.scope !== 'stratagem'),
    (rule) => rule.name,
  ).flatMap((rule) => {
    const options = new Map<string, BattleChoice['options'][number]>()
    let armyWide = false
    let selected: string | undefined
    for (const choice of shown.get(rule)!) {
      armyWide ||= Boolean(choice.armyWide)
      selected ??= choice.selected
      const label = choice.option && optionLabel(choice.option)
      if (!label || options.has(label)) continue
      const named = shown.get(rule)!.filter(({ option }) => option && optionLabel(option) === label)
      const { option, effects } = standingReading(rule, named) ?? choice
      const summary = rule.reading?.optionSummaries?.[option!]
      options.set(label, { label, effects: unshoutedKeywords(effects), ...(summary ? { summary } : {}) })
    }
    const chosen = namedByEffects([...options.values()])
    if (chosen.length < 2) {
      const single = conditionalSwitch(rule, shown.get(rule)!)
      return single ? [single] : []
    }
    // Options worded as conditions, as a bonus that grows if the unit charged, are the player's to check rather than to pick.
    if (chosen.some(({ label }) => /^If /i.test(label))) return []
    // One option another rule keeps always active, as Adept of the Codex keeps Tactical Doctrine, is fixed as several are;
    // offered only when a condition is met, one option is already offered on its own.
    const together = activators.flatMap((activator) => {
      const labels = chosen.flatMap(({ label }) => (activator.names.includes(combatTextKey(label)) ? [label] : []))
      return labels.length > (activator.always ? 0 : 1) ? [{ ...activator, labels }] : []
    })
    const always = together.find((activator) => activator.always)
    const allowed = allowances.filter((allowance) => allowance.rules.includes(rule.name))
    const limit =
      Math.max(rule.reading?.picks ?? 1, ...allowed.flatMap((allowance) => ('limit' in allowance ? [allowance.limit] : []))) +
      allowed.reduce((sum, allowance) => sum + ('extra' in allowance ? allowance.extra : 0), 0)
    const also = allowed.flatMap((allowance) =>
      'also' in allowance
        ? chosen.filter(({ label }) => combatTextKey(label) === combatTextKey(allowance.also)).map(({ label }) => label)
        : [],
    )[0]
    const extent = { limit, ...(also ? { also } : {}), ...(selected ? { selected } : {}) }
    if (always) return [{ rule, options: chosen, armyWide, ...extent, together: { labels: always.labels, source: always.source } }]
    const offered = together.map(({ labels, source }) => ({
      label: togetherLabel({ labels, source }),
      effects: battleChoiceEffects(chosen, labels),
      combines: source,
    }))
    return [{ rule, options: [...chosen, ...offered], armyWide, ...extent }]
  })
}

/** Each part of an option combining others, as "SUSTAINED HITS 1 and LETHAL HITS", unshouted as that part is alone. */
const optionLabel = (option: string) => option.split(' and ').map(unshouted).join(' and ')

/**
 * Options VS Data names only by their place, as "Option 1", where the printed rule names none, each with what it does,
 * as "+1 to Hit" or "Lethal Hits", where every one reads so and no two alike; the option's card holds the rest.
 */
function namedByEffects(options: BattleChoice['options']): BattleChoice['options'] {
  if (!options.every(({ label }) => /^Option \d+$/.test(label))) return options
  const names = options.map(({ effects }) => {
    const parts = effects.map(effectName)
    return parts.every(Boolean) ? uniqueBy(parts, (part) => part).join(', ') : undefined
  })
  if (names.some((name) => !name) || new Set(names).size < names.length) return options
  return options.map((option, at) => ({ ...option, name: names[at]! }))
}

const signed = (value: number) => `${value < 0 ? '−' : '+'}${Math.abs(value)}`
const CHARACTERISTIC_NAMES: Partial<Record<DatasheetCharacteristicKind, string>> = {
  attacks: 'A',
  strength: 'S',
  'armour-penetration': 'AP',
  damage: 'D',
}

const rerolled = (reroll: CombatOptions['hitReroll'] | undefined, roll: string) =>
  reroll === 'ones' ? `Re-roll ${roll} 1s` : reroll && reroll !== 'none' ? `Re-roll ${roll}s` : undefined

/** What one effect changes, in a chip's few words, or nothing for one those can't hold. Phase reminders are worded by it too. */
export function effectName({ role, keyword, characteristic, options, invulnerable, toughness, ...effect }: Effect): string | undefined {
  // Which phases, weapons and models it reaches is the card's to say.
  const reached = new Set(['phases', 'weapon', 'requiresWeaponKeyword', 'bearerOnly'])
  const { hitModifier, woundModifier, hitReroll, woundReroll, ...otherOptions } = options ?? {}
  const against = role === 'defender'
  const rerolls = [rerolled(hitReroll, 'Hit'), rerolled(woundReroll, 'Wound')]
  const stat = characteristic && CHARACTERISTIC_NAMES[characteristic.kind]
  const added = characteristic && Object.keys(characteristic).length === 2 ? characteristic.add : undefined
  if (
    Object.keys(effect).some((key) => !reached.has(key)) ||
    Object.keys(otherOptions).length ||
    (characteristic && !(stat && typeof added === 'number')) ||
    (against && rerolls.some(Boolean))
  )
    return undefined
  const parts = [
    keyword,
    stat && typeof added === 'number' ? `${signed(added)} ${stat}` : undefined,
    hitModifier ? `${signed(hitModifier)} to ${against ? 'be Hit' : 'Hit'}` : undefined,
    woundModifier ? `${signed(woundModifier)} to ${against ? 'be Wounded' : 'Wound'}` : undefined,
    ...rerolls,
    invulnerable ? `${invulnerable}+ invulnerable save` : undefined,
    toughness ? `${signed(toughness)} T` : undefined,
  ].filter((part): part is string => Boolean(part))
  return parts.length ? parts.join(', ') : undefined
}

const unshoutedKeywords = (effects: readonly Effect[]) =>
  effects.map((effect) => (effect.keyword ? { ...effect, keyword: unshouted(effect.keyword) } : effect))

/** Whether the effect holds for every model and target, so a datasheet with neither can show it whole. */
const held = (effect: Effect) => unconditional(effect) && !effect.modelKeywords && !effect.excludedModelKeywords && !effect.bearerOnly

/** Whether the datasheet draws the effect: a weapon's characteristic or ability, the unit's own characteristic, or an ability it gains. */
const drawn = (effect: Effect) =>
  held(effect) &&
  Boolean(
    effect.ability ||
    (effect.role === 'attacker' ? effect.characteristic || effect.keyword || effect.lostKeyword : unitChanges(effect, '').length),
  )

/**
 * A rule that is off until the player meets its condition, as being within range of a friendly model, as one switch the
 * player turns on to see what it gives, with only the effects a datasheet can hold, so only one whose change it draws.
 * Leading a unit and wounds remaining are left out: the list's attachments and the battle's wounds already decide them.
 */
function conditionalSwitch(rule: CombatRule, shown: readonly CombatRuleChoice[]): BattleChoice | undefined {
  const [choice, ...others] = shown
  // The default comes from the reading the switch shows, which a datasheet may already show in force.
  const start = rule.reading ? (rule.reading.shown ?? rule.reading.compiled) : undefined
  const off = (start ? start.defaultChoice : combatRuleDefault(rule)) === 0
  if (!choice || others.length || !off || !choice.effects.some(drawn)) return undefined
  const conditions = choice.label.split(' · ')
  if (conditions.some((condition) => condition === LEADING_CONDITION || woundsRemainingRange(condition))) return undefined
  // A condition the reader keeps even partly to itself is never named as if it were the whole one.
  const unstated = conditions.includes(UNSTATED_CONDITION)
  const label = choice.option ? optionLabel(choice.option) : unstated ? 'Active' : choice.label
  const summary = choice.option ? rule.reading?.optionSummaries?.[choice.option] : undefined
  // A named option's label leads with that option, and a reading with no condition falls back to Active: neither names one.
  const condition = unstated ? '' : conditions.filter((part) => part !== choice.option && part !== 'Active').join(' · ')
  return {
    rule,
    options: [
      {
        label,
        effects: unshoutedKeywords(choice.effects.filter(held)),
        ...(summary ? { summary } : {}),
        ...(condition ? { condition } : {}),
      },
    ],
    // A Detachment rule whose condition says nothing of the unit, as one the army meets by a kill, is the army's.
    armyWide: Boolean(choice.armyWide) || (rule.scope === 'detachment' && unstated),
    limit: 1,
    ...(choice.selected ? { selected: choice.selected } : {}),
  }
}

/** A word as a rule's name says it, singular or plural, as "Doctrine" is in Combat Doctrines. */
const nameWord = (word: string) => word.toLowerCase().replace(/s$/, '')

/**
 * What each option's chip reads: what it does where its label only numbers it, and otherwise its label less the closing
 * words every option shares where the rule's name already says them, as each Doctrina Imperative's "Imperative" or each
 * At All Costs option's "At All Costs"; shared words the name doesn't say, as "re-roll", are the option's to keep.
 */
export function battleChipLabels(rule: string, options: BattleChoice['options']) {
  const named = new Set(rule.split(' ').map(nameWord))
  const words = options.map(({ label }) => label.split(' '))
  let shared = 0
  while (
    options.length > 1 &&
    words.every((each) => each.length > shared + 1 && each.at(-1 - shared) === words[0]!.at(-1 - shared)) &&
    named.has(nameWord(words[0]!.at(-1 - shared)!))
  )
    shared++
  return new Map(options.map(({ label, name }, at) => [label, name ?? words[at]!.slice(0, words[at]!.length - shared).join(' ')]))
}

/** The attacks a named option holds for, where its chip leaves out that they are only melee or only ranged ones. */
export function battleOptionAttacks(effects: readonly Effect[]) {
  const phases = new Set(effects.flatMap((effect) => effect.phases))
  return phases.size === 1 ? `${phases.has('melee') ? 'Melee' : 'Ranged'} attacks only` : undefined
}

/** The options a saved pick names: one under an earlier spelling is that option, and any pick for a switch is the switch. */
export function savedBattleChoice({ options }: BattleChoice, saved: readonly string[]) {
  if (options.length === 1) return saved.length ? [options[0]!.label] : []
  return saved.map((label) => options.find((option) => combatTextKey(option.label) === combatTextKey(label))?.label ?? label)
}

/** How options another rule makes active together read, as "Both · Cognitive Reinforcement", or the one it keeps active. */
export const togetherLabel = ({ labels, source }: NonNullable<BattleChoice['together']>) =>
  `${labels.length === 1 ? labels[0] : labels.length === 2 ? 'Both' : 'All'} · ${source}`

const battleChoiceEffects = (options: BattleChoice['options'], labels: readonly string[]) =>
  options.flatMap((option) => (labels.includes(option.label) ? option.effects : []))

/** The effects a unit has from a choice, given the options the player picked. */
export function battleChoiceActive({ options, together, limit, also }: BattleChoice, picked: readonly string[]) {
  const kept = picked.slice(-limit)
  // Another rule keeps its options active on top of the pick, as Adept of the Codex keeps Tactical Doctrine beside the army's.
  if (together) return battleChoiceEffects(options, [...together.labels, ...kept.filter((label) => !together.labels.includes(label))])
  const labels = also && kept.length && !kept.includes(also) ? [...kept, also] : kept
  return labels.length ? battleChoiceEffects(options, labels) : undefined
}

/** The datasheet as the chosen options leave it: weapon abilities and characteristics, the unit's own, and abilities it gains. */
export function battleChoiceSheet(sheet: Datasheet, active: readonly ActiveCombatRule[]): Datasheet {
  const changes = active.flatMap((rule) => rule.effects.flatMap((effect) => (unconditional(effect) ? unitChanges(effect, rule.name) : [])))
  const armed = withGainedAbilities(combatRuleProfiles(sheet, active, 'attacker'), active)
  if (!changes.length) return armed
  return {
    ...armed,
    profiles: armed.profiles.map((profile) =>
      datasheetProfileKind(profile.type) === 'unit'
        ? {
            ...profile,
            values: profile.values.map((value) => {
              const kind = datasheetCharacteristicKind(value.name)
              const own = changes.filter((change) => change.kind === kind)
              if (!own.length) return value
              const set = own.reduce<number | undefined>((given, change) => ('set' in change ? change.set : given), undefined)
              const add = own.reduce((sum, change) => {
                if ('set' in change) return sum
                if (!('best' in change)) return sum + change.add
                // A Save improves only down to the best the rule allows.
                const current = Number.parseInt(value.value) + sum
                return sum - Math.max(0, Math.min(change.by, current - change.best))
              }, 0)
              return add || set !== undefined
                ? adjustedCharacteristic(
                    value,
                    add,
                    own.map((change) => change.source),
                    set,
                  )
                : value
            }),
          }
        : profile,
    ),
  }
}

function withGainedAbilities(sheet: Datasheet, active: readonly ActiveCombatRule[]): Datasheet {
  const has = new Set(sheet.abilities.map(({ name }) => name.toLowerCase()))
  const gained = uniqueBy(
    active.flatMap((rule) =>
      rule.effects.flatMap((effect) =>
        effect.ability && unconditional(effect) && !has.has(effect.ability.toLowerCase())
          ? [
              {
                id: `granted:${rule.name}:${effect.ability}`,
                name: effect.ability,
                source: rule.name,
                description: null,
                kind: 'core' as const,
              },
            ]
          : [],
      ),
    ),
    ({ name }) => name.toLowerCase(),
  )
  return gained.length ? { ...sheet, abilities: [...sheet.abilities, ...gained] } : sheet
}

type UnitChange = { kind: DatasheetCharacteristicKind; source: string } & ({ add: number } | { set: number } | { by: number; best: number })

/** The unit characteristics an effect changes, as a datasheet's stat line shows them. */
function unitChanges(effect: Effect, source: string): UnitChange[] {
  if (effect.role !== 'defender') return []
  const stat = effect.unitStat
  return [
    ...(stat?.set !== undefined ? [{ kind: stat.kind, set: stat.set, source }] : []),
    ...(stat?.add ? [{ kind: stat.kind, add: stat.add, source }] : []),
    ...(effect.toughness ? [{ kind: 'toughness' as const, add: effect.toughness, source }] : []),
    ...(effect.wounds ? [{ kind: 'wounds' as const, add: effect.wounds, source }] : []),
    ...(effect.improveSave ? [{ kind: 'save' as const, ...effect.improveSave, source }] : []),
  ]
}
