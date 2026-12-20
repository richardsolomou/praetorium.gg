import type { ArmyChoiceUse } from './battle'
import type { BattleChoice } from './battleChoices'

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

/** The army's pick of a rule as the battle stands: the option its latest use for the whole army named. */
export const armyChoicePick = (uses: readonly ArmyChoiceUse[], rule: string): string | undefined =>
  uses.findLast((use) => use.rule === rule && use.unitKey === undefined)?.option

/** A rule's uses for the whole army, or, with `unitKey`, for that one unit. */
export const choiceUsesOf = (uses: readonly ArmyChoiceUse[], rule: string, unitKey?: string) =>
  uses.filter((use) => use.rule === rule && use.unitKey === unitKey)

/** The units a rule was used for on their own, in the order their first use was recorded. */
export const choiceUseUnits = (uses: readonly ArmyChoiceUse[], rule: string): string[] => [
  ...new Set(uses.flatMap((use) => (use.rule === rule && use.unitKey !== undefined ? [use.unitKey] : []))),
]
