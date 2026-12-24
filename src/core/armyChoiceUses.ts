import { armyChoiceActive, type ChoiceClock, type FrozenChoiceLimit } from './armyChoiceLimits'
import type { ArmyChoiceUse } from './battle'
import { type BattleChoice, battleChoices, savedBattleChoice } from './battleChoices'
import { uniqueBy } from './collections'
import type { CombatRule } from './combatRules'

/**
 * Whether a battle records each round's use of the choice for the army (`use-army-choice`), as Combat Doctrines: an
 * army-wide pick between options. A pick only the units selected for it hold, as Halo Override, and options another
 * rule keeps on together stay as the unit's datasheet keeps them; one kept on beside the others, as Adept of the Codex
 * keeps Tactical Doctrine, still leaves the army's pick to record.
 */
export const recordsArmyUses = (choice: BattleChoice) =>
  choice.armyWide &&
  !choice.selected &&
  choice.options.length > 1 &&
  choice.options.some(({ label }) => !choice.together?.labels.includes(label))

/**
 * The army's row of picks it records uses of, read across every unit it fielded, as not every unit holds its army's
 * rules: a Rhino has no Tyrannical Motivation. A unit read as none, as one whose datasheet failed, adds nothing. Each
 * unit is read without its Stratagems: one that makes options active together, as Transcendent Cogitation makes both
 * Doctrina Imperatives, is used on one unit it targets, so its option stays on that unit's datasheet.
 */
export const armyWideChoices = (units: readonly ({ rules: readonly CombatRule[] } | null | undefined)[]): BattleChoice[] =>
  uniqueBy(
    units.flatMap((unit) => (unit ? battleChoices(unit.rules.filter((rule) => rule.scope !== 'stratagem')).filter(recordsArmyUses) : [])),
    (choice) => choice.rule.name,
  )

/**
 * The options a rule's uses for the whole army named in the round of its latest, oldest first, as a rule such as Blessings
 * of Khorne allows more than one at once. Read only through `armyPickShown`, which reads the list's limits first.
 */
const latestRoundPicks = (uses: readonly ArmyChoiceUse[], rule: string): string[] => {
  const army = choiceUsesOf(uses, rule)
  const round = army.at(-1)?.round
  return army.flatMap((use) => (use.round === round ? [use.option] : []))
}

/**
 * The army's pick of a rule a battle records, as every reader of it besides the side panel shows it, as a unit's
 * datasheet does. Under the limits its list froze, what the army has active at `clock`, as its side panel shows it
 * (`armyChoiceActive`): every pick that builds up, as Harbingers of Dread's, each part's, none that ended, and the valid one
 * over one synced past the limits. A list fielded before limits, or a read with no clock, keeps its latest round's
 * options, up to as many as the rule allows at once.
 */
export function armyPickShown(
  choice: BattleChoice,
  uses: readonly ArmyChoiceUse[],
  limits: readonly FrozenChoiceLimit[] | undefined,
  clock: ChoiceClock | null,
): string[] {
  const rule = choice.rule.name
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

/** A rule's uses for the whole army, or, with `unitKey`, for that one unit. */
export const choiceUsesOf = (uses: readonly ArmyChoiceUse[], rule: string, unitKey?: string) =>
  uses.filter((use) => use.rule === rule && use.unitKey === unitKey)

/**
 * A rule's uses across the units one line stands for, as an attached unit whose squad recorded its own while its leader
 * was destroyed: each round's of the unit that recorded the newest, as the battle moves a round's uses last when they change.
 * Uses naming a source are read apart by it, as two members' abilities each giving the unit a pick of the rule.
 */
export const choiceUsesAcross = (uses: readonly ArmyChoiceUse[], rule: string, unitKeys: readonly string[]) => {
  const each = uses.filter((use) => use.rule === rule && use.unitKey !== undefined && unitKeys.includes(use.unitKey))
  return each.filter((use) => use.unitKey === each.findLast((later) => later.round === use.round && later.source === use.source)!.unitKey)
}

/**
 * The options used this round once the player presses one: pressing a used one takes it back, and another is used beside
 * the round's others, the oldest giving way past the rule's limit, so a rule allowing one replaces it.
 */
export const pressedChoiceOptions = (now: readonly string[], option: string, limit: number): string[] =>
  now.includes(option) ? now.filter((used) => used !== option) : [...now, option].slice(-limit)

/** A `use-army-choice`'s option and the round's others it keeps beside it. */
export type ChoiceUseChange = { option: string | null; alongside?: string[] }

/**
 * What a `use-army-choice` sends to leave this round's options `next` where `now` are used: the option it adds, or none
 * to take one back, beside the ones it keeps. A rule allowing one sends no `alongside`, as every use did before it.
 */
export function choiceUseChange(now: readonly string[], next: readonly string[]): ChoiceUseChange {
  const option = next.findLast((candidate) => !now.includes(candidate)) ?? null
  const alongside = next.filter((kept) => kept !== option)
  return alongside.length ? { option, alongside } : { option }
}

/**
 * What pressing `option` of `choice` sends where this round's uses are `used`. The uses read in the options' own
 * spelling, as the controls show them, so a use saved under an older spelling is taken back rather than used again.
 */
export function pressedChoiceChange(choice: BattleChoice, used: readonly string[], option: string): ChoiceUseChange {
  const now = savedBattleChoice(choice, used)
  return choiceUseChange(now, pressedChoiceOptions(now, option, choice.limit))
}

/**
 * What pressing an option of `choice` on a datasheet sends, where the control showed `shown` and now holds `options`: the
 * one option the press added, or else took off, pressed against this round's uses `used`, as the side panel presses it.
 * The control may show an earlier round's pick, so taking one off with nothing used this round uses it again, and adding
 * one beside it uses only the one added. Nothing changed sends nothing.
 */
export function datasheetChoiceChange(choice: BattleChoice, used: readonly string[], shown: readonly string[], options: readonly string[]) {
  const pressed = options.findLast((option) => !shown.includes(option)) ?? shown.find((option) => !options.includes(option))
  return pressed === undefined ? null : pressedChoiceChange(choice, used, pressed)
}

/** The units a rule was used for on their own, in the order their first use was recorded. */
export const choiceUseUnits = (uses: readonly ArmyChoiceUse[], rule: string): string[] => [
  ...new Set(uses.flatMap((use) => (use.rule === rule && use.unitKey !== undefined ? [use.unitKey] : []))),
]
