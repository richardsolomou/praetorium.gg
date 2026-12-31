import { type ChoiceRule, type ChoiceRuleLookup, choiceRuleKey, combatChoiceRule, exactChoiceName, sameChoiceRule } from './choiceRule'
import { armyChoiceActive, type ChoiceClock, type FrozenChoiceLimit } from './armyChoiceLimits'
import type { ArmyChoiceUse } from './battle'
import { type BattleChoice, battleChoices, savedBattleChoice } from './battleChoices'
import { uniqueBy } from './collections'
import type { CombatRule } from './combatRules'

/**
 * False for a pick only selected units hold (Halo Override) and options another rule keeps on together; one kept on beside
 * the others (Adept of the Codex) still leaves the army's pick to record.
 */
export const recordsArmyUses = (choice: BattleChoice) =>
  choice.armyWide &&
  !choice.selected &&
  choice.options.length > 1 &&
  choice.options.some(({ label }) => !choice.together?.labels.includes(label))

/**
 * Read across every unit, as not all hold the army's rules (a Rhino has no Tyrannical Motivation), and without Stratagems,
 * whose options stay on the one unit they target (Transcendent Cogitation).
 */
export const armyWideChoices = (units: readonly ({ rules: readonly CombatRule[] } | null | undefined)[]): BattleChoice[] =>
  uniqueBy(
    units.flatMap((unit) => (unit ? battleChoices(unit.rules.filter((rule) => rule.scope !== 'stratagem')).filter(recordsArmyUses) : [])),
    (choice) => choiceRuleKey(combatChoiceRule(choice.rule)),
  )

/** Ignores the list's limits, so read it only through `armyPickShown`. */
const latestRoundPicks = (uses: readonly ArmyChoiceUse[], rule: ChoiceRuleLookup): string[] => {
  const army = choiceUsesOf(uses, rule)
  const round = army.at(-1)?.round
  return army.flatMap((use) => (use.round === round ? [use.option] : []))
}

/**
 * With frozen limits and a `clock`, what the side panel shows (`armyChoiceActive`); a list from before limits, or a read
 * with no clock, keeps its latest round's options up to the rule's count.
 */
export function armyPickShown(
  choice: BattleChoice,
  uses: readonly ArmyChoiceUse[],
  limits: readonly FrozenChoiceLimit[] | undefined,
  clock: ChoiceClock | null,
): string[] {
  const rule = combatChoiceRule(choice.rule)
  const active =
    clock &&
    armyChoiceActive(
      limits,
      rule,
      uses,
      clock,
      choice.options.map(({ label }) => label),
    )
  return savedBattleChoice(choice, active ?? latestRoundPicks(uses, rule).slice(-choice.limit))
}

/** The army's own, never one unit's. */
export const choiceUsesOf = (uses: readonly ArmyChoiceUse[], rule: ChoiceRuleLookup) =>
  uses.filter((use) => sameChoiceRule(use, rule, exactChoiceName) && use.unitKey === undefined)

/**
 * One line can stand for several units, as a squad and its destroyed leader: each round reads the unit that recorded last,
 * and uses naming a source are read apart by it.
 */
export const choiceUsesAcross = (uses: readonly ArmyChoiceUse[], rule: ChoiceRuleLookup, unitKeys: readonly string[]) => {
  const each = uses.filter(
    (use) => sameChoiceRule(use, rule, exactChoiceName) && use.unitKey !== undefined && unitKeys.includes(use.unitKey),
  )
  return each.filter((use) => use.unitKey === each.findLast((later) => later.round === use.round && later.source === use.source)!.unitKey)
}

/** Pressing a used option takes it back; past the rule's limit the oldest gives way. */
export const pressedChoiceOptions = (now: readonly string[], option: string, limit: number): string[] =>
  now.includes(option) ? now.filter((used) => used !== option) : [...now, option].slice(-limit)

export type ChoiceUseChange = Pick<ChoiceRule, 'ruleRecord'> & { option: string | null; alongside?: string[] }

/** A rule allowing one sends no `alongside`, as every use did before that field. */
export function choiceUseChange(now: readonly string[], next: readonly string[]): ChoiceUseChange {
  const option = next.findLast((candidate) => !now.includes(candidate)) ?? null
  const alongside = next.filter((kept) => kept !== option)
  return alongside.length ? { option, alongside } : { option }
}

/** Uses are read in the options' own spelling, so one saved under an older spelling is taken back rather than used again. */
export function pressedChoiceChange(choice: BattleChoice, used: readonly string[], option: string): ChoiceUseChange {
  const now = savedBattleChoice(choice, used)
  return choiceUseChange(now, pressedChoiceOptions(now, option, choice.limit))
}

/**
 * The control may show an earlier round's pick (`shown`), so taking one off with nothing used this round uses it again, and
 * adding one beside it uses only the one added.
 */
export function datasheetChoiceChange(choice: BattleChoice, used: readonly string[], shown: readonly string[], options: readonly string[]) {
  const pressed = options.findLast((option) => !shown.includes(option)) ?? shown.find((option) => !options.includes(option))
  return pressed === undefined ? null : pressedChoiceChange(choice, used, pressed)
}
