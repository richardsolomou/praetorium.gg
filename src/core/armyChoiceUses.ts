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

/**
 * A rule's uses across the units one line stands for, as an attached unit whose squad recorded its own while its leader
 * was destroyed: one a round, the newest, as the battle keeps one a round for each unit and moves a replaced use last.
 */
export const choiceUsesAcross = (uses: readonly ArmyChoiceUse[], rule: string, unitKeys: readonly string[]) => {
  const each = uses.filter((use) => use.rule === rule && use.unitKey !== undefined && unitKeys.includes(use.unitKey))
  return each.filter((use, at) => !each.slice(at + 1).some((later) => later.round === use.round))
}

/** The units a rule was used for on their own, in the order their first use was recorded. */
export const choiceUseUnits = (uses: readonly ArmyChoiceUse[], rule: string): string[] => [
  ...new Set(uses.flatMap((use) => (use.rule === rule && use.unitKey !== undefined ? [use.unitKey] : []))),
]
