import { choiceTextKey } from './choiceRule'

export type ChoiceOption = { label: string; optionId?: string; aliases?: readonly string[] }
export type MenuOption = ChoiceOption & { ruleRecord: string; optionId: string }

/** The sole label fallback for options saved before the catalogue supplied identities. */
export function legacyOptionLabelMatches(option: ChoiceOption, saved: string, key = choiceTextKey): boolean {
  const wanted = key(saved)
  return [option.label, ...(option.aliases ?? [])].some((label) => key(label) === wanted)
}

/** Option IDs are local to the menu. Callers with a menu reference check that record first. */
export function sameChoiceOption(left: ChoiceOption, right: ChoiceOption, key = choiceTextKey): boolean {
  return right.optionId === undefined ? legacyOptionLabelMatches(left, right.label, key) : left.optionId === right.optionId
}
