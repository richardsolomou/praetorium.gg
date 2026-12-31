import { legacyOptionLabelMatches, sameChoiceOption, type ChoiceOption } from './choiceOption'
import { type ChoiceRule, combatChoiceRule, sameChoiceRule, exactChoiceName, uniqueChoiceRules } from './choiceRule'
import { uniqueBy } from './collections'
import { combatTextKey, LEADING_CONDITION, UNSTATED_CONDITION, unshouted } from './combatRuleCompiler'
import {
  type ActiveCombatRule,
  activatedMenuOptions,
  combatChoiceOption,
  adjustedCharacteristic,
  choiceWoundsRemaining,
  type CombatRule,
  type CombatRuleChoice,
  combatRuleDefault,
  combatRuleProfiles,
  shownRuleChoices,
  standingReading,
} from './combatRules'
import type { StratagemLimit } from './battleStratagems'
import type { CombatOptions } from './combat'
import type { Datasheet, DatasheetCharacteristicKind } from './datasheet'
import { datasheetCharacteristicKind, datasheetProfileKind } from './datasheetStructure'
import type { ReminderTiming } from './reminders'

/**
 * A rule whose option a player picks during the battle, as a Doctrina Imperative, or one switch for a rule that holds only while its
 * condition is met.
 */
export type BattleChoice = {
  rule: CombatRule
  /**
   * `condition` is a switch's, where its reading names it whole; `name` replaces the label of an option VS Data only numbers, while the
   * label stays the saved name; `combines` names the rule that makes this option of several together.
   */
  options: (ChoiceOption & {
    effects: ActiveCombatRule['effects']
    summary?: string
    condition?: string
    name?: string
    combines?: string
  })[]
  /** Otherwise each unit has its own, as an Order. */
  armyWide: boolean
  /** The keyword a unit gains when the player selects it, as Halo Override; only selected units have the army's pick. */
  selected?: string
  /** The options another of the unit's rules (`source`) always keeps active, as Cognitive Reinforcement or Adept of the Codex does. */
  together?: { labels: string[]; source: string }
  /** How many options the unit can be in at once, more than one where an officer or Warrior Elite allows it. */
  limit: number
  /** An option the unit is also in whenever it is in another, as Take Cover! under some officers. */
  also?: string
}

/**
 * What a unit's rule allows a choice named by the plural its options go by, as Orders: a higher limit, more on top of it (Warrior Elite),
 * or an option that comes with any other.
 */
type Allowance = { options: string; menuTargets?: { ruleRecord: string; also?: string }[] } & (
  | { limit: number }
  | { extra: number }
  | { also: string }
)
/** `leading` where it holds only while the unit leads another. */
export type StatedAllowance = Allowance & { leading?: true }
/** `rules` names those whose facts say they offer its options. */
export type BattleChoiceAllowance = Allowance & { rules: string[]; targets?: ChoiceRule[] }

export type ChoiceLasts = 'phase' | 'battle-round' | 'next-own-turn' | 'next-own-command-phase' | 'battle' | 'until-completed'
/** A moment of the battle, only in the battle rounds `rounds` names, or one before the first battle round. */
export type ChoiceMoment = (ReminderTiming & { rounds?: number[] }) | { moment: 'battle-formations' | 'battle-start' }
/**
 * `choose` at most this many at one moment, or `roll` dice; each `at` moment opens a new pick, `stacks` where it joins the earlier ones,
 * and `starts` are active from the start.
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
 * One part of a pick made of parts, as Code Chivalric's Oath is a Deed and a Quality; nothing limits a part on its own, as the selection
 * around the parts never limits more than they do.
 */
export type ChoicePart = { name: string; options: string[]; choose: number; roll?: ChoiceSelection['roll']; lasts: ChoiceLasts }
/**
 * Spent options of another rule the army may pick again `count` times, any of them or only `options`, as Mastered Doctrines does while
 * the army has Marneus Calgar.
 */
export type ChoiceExtraUse = ChoiceRule & { options?: string[]; count: number; whileArmyHas?: string[] }
/** A rule's own pick of another rule's options: who takes it, how it sits beside the army's, which options, how often and how long. */
export type ChoicePick = ChoiceRule & {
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
/** A rule's selection in place of another's, as Manifold Maladies gives Nurgle's Gift a new pick each round. */
export type ChoiceOverride = ChoiceRule & { selection: ChoiceSelection }
/** The only options of another rule that matching units can ever have, as the Death Company's. */
export type ChoiceRestriction = ChoiceRule & { only: string[]; units: string[] }
/** `source` is the ability or Enhancement that gives it, as Strategic Acumen. */
export type BattleChoicePick = ChoicePick & { source: string }
/** A pick a Stratagem gives its target. */
export type StratagemChoicePick = BattleChoicePick & { stratagem: string; stratagemLimit: StratagemLimit }

export const allowancesWhile = (stated: readonly StatedAllowance[], attached: boolean): Allowance[] =>
  stated.flatMap(({ leading, ...allowance }) => (leading && !attached ? [] : [allowance]))

type Effect = ActiveCombatRule['effects'][number]
const unconditional = (effect: Effect) =>
  !effect.condition && !effect.targetKeywords && !effect.excludedTargetKeywords && !effect.attackerKeywords

/**
 * An option's condition, as being near a Battleline unit, is the player's to check, so each option is read without it where its words
 * allow (`standingReading`).
 */
export function battleChoices(rules: readonly CombatRule[], allowances: readonly BattleChoiceAllowance[] = []): BattleChoice[] {
  const shown = new Map(rules.map((rule) => [rule, shownRuleChoices(rule)]))
  // A rule that makes options of another active together: always where it is on by default, otherwise when its condition is met.
  const activators = rules.flatMap((rule) =>
    shown.get(rule)!.flatMap((choice, at) => {
      return choice.effects.some((effect) => effect.activates?.length || effect.activatesOptions?.length)
        ? [{ source: rule.name, effects: choice.effects, targets: rule.choiceTargets, always: combatRuleDefault(rule) === at + 1 }]
        : []
    }),
  )
  return uniqueChoiceRules(
    rules.filter((rule) => rule.scope !== 'stratagem'),
    combatChoiceRule,
  ).flatMap((rule) => {
    const options = new Map<string, BattleChoice['options'][number]>()
    let armyWide = false
    let selected: string | undefined
    for (const choice of shown.get(rule)!) {
      armyWide ||= Boolean(choice.armyWide)
      selected ??= choice.selected
      const label = choice.option && optionLabel(choice.option)
      const key = choice.optionId ?? label
      if (!label || !key || options.has(key)) continue
      const named = shown
        .get(rule)!
        .filter((other) => other.option && (choice.optionId ? other.optionId === choice.optionId : optionLabel(other.option) === label))
      const { option, effects } = standingReading(rule, named) ?? choice
      const summary = rule.reading?.optionSummaries?.[option!]
      options.set(key, { ...combatChoiceOption(choice), label, effects: unshoutedKeywords(effects), ...(summary ? { summary } : {}) })
    }
    const chosen = namedByEffects([...options.values()])
    if (chosen.length < 2) {
      const single = conditionalSwitch(rule, shown.get(rule)!)
      return single ? [single] : []
    }
    // Options worded as conditions are the player's to check rather than to pick.
    if (chosen.some(({ label }) => /^If /i.test(label))) return []
    // One option kept always active is fixed as several are; offered only when a condition is met, it is already offered on its own.
    const target = combatChoiceRule(rule)
    const together = activators.flatMap((activator) => {
      const active = activatedMenuOptions(activator.effects, activator.targets, target)
      const labels = chosen
        .filter((option) => active.some((wanted) => sameChoiceOption(option, wanted, combatTextKey)))
        .map(({ label }) => label)
      return labels.length > (activator.always ? 0 : 1) ? [{ ...activator, labels }] : []
    })
    const always = together.find((activator) => activator.always)
    const allowed = allowances.filter((allowance) =>
      (allowance.targets ?? allowance.rules).some((candidate) => sameChoiceRule(candidate, target, exactChoiceName)),
    )
    const limit =
      Math.max(rule.reading?.picks ?? 1, ...allowed.flatMap((allowance) => ('limit' in allowance ? [allowance.limit] : []))) +
      allowed.reduce((sum, allowance) => sum + ('extra' in allowance ? allowance.extra : 0), 0)
    const also = allowed.flatMap((allowance) =>
      'also' in allowance
        ? chosen
            .filter((option) =>
              legacyOptionLabelMatches(
                option,
                allowance.menuTargets?.find(({ ruleRecord }) => ruleRecord === target.ruleRecord)?.also ?? allowance.also,
                combatTextKey,
              ),
            )
            .map(({ label }) => label)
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

const optionLabel = (option: string) => option.split(' and ').map(unshouted).join(' and ')

/** Names options VS Data only numbers, as "Option 1", by what each does, where every one reads so and no two alike. */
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

/** Undefined where a chip's few words can't hold it. */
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

const held = (effect: Effect) => unconditional(effect) && !effect.modelKeywords && !effect.excludedModelKeywords && !effect.bearerOnly

const drawn = (effect: Effect) =>
  held(effect) &&
  Boolean(
    effect.ability ||
    (effect.role === 'attacker' ? effect.characteristic || effect.keyword || effect.lostKeyword : unitChanges(effect, '').length),
  )

/**
 * Only a rule whose change a datasheet draws; leading a unit and wounds remaining are left out, as the attachments and the battle's
 * wounds already decide them.
 */
function conditionalSwitch(rule: CombatRule, shown: readonly CombatRuleChoice[]): BattleChoice | undefined {
  const [choice, ...others] = shown
  // The default comes from the reading the switch shows, which a datasheet may already show in force.
  const start = rule.reading ? (rule.reading.shown ?? rule.reading.compiled) : undefined
  const off = (start ? start.defaultChoice : combatRuleDefault(rule)) === 0
  if (!choice || others.length || !off || !choice.effects.some(drawn)) return undefined
  const conditions = choice.label.split(' · ')
  if (conditions.includes(LEADING_CONDITION) || choiceWoundsRemaining(choice)) return undefined
  // A condition the reader keeps even partly to itself is never named as if it were whole.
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

const nameWord = (word: string) => word.toLowerCase().replace(/s$/, '')

/**
 * What the option does where its label only numbers it, else its label less the closing words every option shares where the rule's name
 * already says them, as each Doctrina Imperative's "Imperative".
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

/** Said only where the chip leaves out that they are melee or ranged attacks alone. */
export function battleOptionAttacks(effects: readonly Effect[]) {
  const phases = new Set(effects.flatMap((effect) => effect.phases))
  return phases.size === 1 ? `${phases.has('melee') ? 'Melee' : 'Ranged'} attacks only` : undefined
}

/** An option under an earlier spelling is that option, and any pick for a switch is the switch. */
export function savedBattleChoice({ options }: BattleChoice, saved: readonly string[]) {
  if (options.length === 1) return saved.length ? [options[0]!.label] : []
  return saved.map((label) => options.find((option) => legacyOptionLabelMatches(option, label, combatTextKey))?.label ?? label)
}

export const togetherLabel = ({ labels, source }: NonNullable<BattleChoice['together']>) =>
  `${labels.length === 1 ? labels[0] : labels.length === 2 ? 'Both' : 'All'} · ${source}`

const battleChoiceEffects = (options: BattleChoice['options'], labels: readonly string[]) =>
  options.flatMap((option) => (labels.includes(option.label) ? option.effects : []))

export function battleChoiceActive({ options, together, limit, also }: BattleChoice, picked: readonly string[]) {
  const kept = picked.slice(-limit)
  // Another rule keeps its options active on top of the pick, as Adept of the Codex keeps Tactical Doctrine beside the army's.
  if (together) return battleChoiceEffects(options, [...together.labels, ...kept.filter((label) => !together.labels.includes(label))])
  const labels = also && kept.length && !kept.includes(also) ? [...kept, also] : kept
  return labels.length ? battleChoiceEffects(options, labels) : undefined
}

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
