import type { ArmyChoiceUse } from './battle'
import { type BattleChoice, battleChoices, savedBattleChoice } from './battleChoices'
import { uniqueBy } from './collections'
import { combatTextKey } from './combatRuleCompiler'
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
 * The army's pick of a rule as the battle stands: the options its uses for the whole army named in the round of its
 * latest, oldest first, as a rule such as Blessings of Khorne allows more than one at once.
 */
export const armyChoicePicks = (uses: readonly ArmyChoiceUse[], rule: string): string[] => {
  const army = choiceUsesOf(uses, rule)
  const round = army.at(-1)?.round
  return army.flatMap((use) => (use.round === round ? [use.option] : []))
}

/** A rule's uses for the whole army, or, with `unitKey`, for that one unit. */
export const choiceUsesOf = (uses: readonly ArmyChoiceUse[], rule: string, unitKey?: string) =>
  uses.filter((use) => use.rule === rule && use.unitKey === unitKey)

/**
 * A rule's uses across the units one line stands for, as an attached unit whose squad recorded its own while its leader
 * was destroyed: each round's of the unit that recorded the newest, as the battle moves a round's uses last when they change.
 */
export const choiceUsesAcross = (uses: readonly ArmyChoiceUse[], rule: string, unitKeys: readonly string[]) => {
  const each = uses.filter((use) => use.rule === rule && use.unitKey !== undefined && unitKeys.includes(use.unitKey))
  return each.filter((use) => use.unitKey === each.findLast((later) => later.round === use.round)!.unitKey)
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
  const pressed = pressedOption(shown, options)
  return pressed === undefined ? null : pressedChoiceChange(choice, used, pressed)
}

/** The one option a press on a control showing `shown` added, or else took off, where it now holds `options`. */
const pressedOption = (shown: readonly string[], options: readonly string[]) =>
  options.findLast((option) => !shown.includes(option)) ?? shown.find((option) => !options.includes(option))

/**
 * The battle's record of an army's uses as one unit's datasheet reads it, this round being `round`: `unitKeys` the units
 * whose own uses are the datasheet's, its own first, then the others of the attached unit it stands in.
 */
export type UnitChoiceUses = { uses: readonly ArmyChoiceUse[]; round: number; unitKeys: readonly string[] }

/** The unit's own uses of a rule this round, as the side panel's line for it reads them (`choiceUsesAcross`). */
const unitRoundUses = ({ uses, round, unitKeys }: UnitChoiceUses, rule: string) =>
  choiceUsesAcross(uses, rule, unitKeys).filter((use) => use.round === round)

/** Whether the army's own row of a rule (`army`, as `armyWideChoices` reads it) offers an option. */
const armyOffers = (army: BattleChoice | undefined, option: string) =>
  army?.options.some(({ label }) => combatTextKey(label) === combatTextKey(option)) ?? false

/** Whether the unit used an option of the rule this round the army's row lacks, as the Both a Stratagem gives it. */
const holdsUnitOnly = (army: BattleChoice | undefined, own: readonly ArmyChoiceUse[]) => own.some(({ option }) => !armyOffers(army, option))

/**
 * The options a unit's datasheet shows used for a rule the battle records: the army's latest pick, unless the unit used
 * an option this round the army's row lacks, as the Both Transcendent Cogitation gives the one unit it targets; then the
 * unit's own uses this round. A unit's own use of one of the army's options, as a Captain's Strategic Acumen, stays on
 * the side panel's line for it.
 */
export function unitChoicePicks(choice: BattleChoice, army: BattleChoice | undefined, battle: UnitChoiceUses): string[] {
  const own = unitRoundUses(battle, choice.rule.name)
  const picks = holdsUnitOnly(army, own) ? own.map((use) => use.option) : armyChoicePicks(battle.uses, choice.rule.name)
  return savedBattleChoice(choice, picks.slice(-choice.limit))
}

/**
 * What pressing an option of `choice` on a unit's datasheet records, where the control showed `shown` and now holds
 * `options`, as `datasheetChoiceChange` reads the press: an option the army's row lacks, as a Stratagem's Both, only the
 * unit it targets uses, so it changes the unit's own uses this round, under the unit that recorded them. So does any press
 * while the card shows such a use: the card then hides the army's uses, so pressing one of them there would otherwise
 * take it back for the whole army. Any other press changes the army's uses this round.
 */
export function unitChoicePress(
  choice: BattleChoice,
  army: BattleChoice | undefined,
  battle: UnitChoiceUses,
  shown: readonly string[],
  options: readonly string[],
): { change: ChoiceUseChange; unitKey?: string } | null {
  const rule = choice.rule.name
  const pressed = pressedOption(shown, options)
  if (pressed === undefined) return null
  const own = unitRoundUses(battle, rule)
  const unitKey = own.at(-1)?.unitKey ?? battle.unitKeys[0]
  if (unitKey !== undefined && (!armyOffers(army, pressed) || holdsUnitOnly(army, own))) {
    const used = own.map((use) => use.option)
    return { change: pressedChoiceChange(choice, used, pressed), unitKey }
  }
  const now = choiceUsesOf(battle.uses, rule).flatMap((use) => (use.round === battle.round ? [use.option] : []))
  const change = datasheetChoiceChange(choice, now, shown, options)
  return change && { change }
}

/** The units a rule was used for on their own, in the order their first use was recorded. */
export const choiceUseUnits = (uses: readonly ArmyChoiceUse[], rule: string): string[] => [
  ...new Set(uses.flatMap((use) => (use.rule === rule && use.unitKey !== undefined ? [use.unitKey] : []))),
]
