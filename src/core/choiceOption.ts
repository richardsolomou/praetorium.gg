import { choiceTextKey, type ChoiceRule } from './choiceRule'

export type ChoiceOption = { label: string; optionId?: string; aliases?: readonly string[] }
export type MenuOption = ChoiceOption & { ruleRecord: string; optionId: string }

/** The sole label fallback for options saved before the catalogue supplied identities. */
export function legacyOptionLabelMatches(left: ChoiceOption | string, right: ChoiceOption | string, key = choiceTextKey): boolean {
  const given = typeof left === 'string' ? [left] : [left.label, ...(left.aliases ?? [])]
  const wanted = typeof right === 'string' ? [right] : [right.label, ...(right.aliases ?? [])]
  return given.some((label) => wanted.some((other) => key(label) === key(other)))
}

/** Option IDs are local to the menu. Callers with a menu reference check that record first. */
export function sameChoiceOption(left: ChoiceOption, right: ChoiceOption, key = choiceTextKey): boolean {
  return right.optionId === undefined ? legacyOptionLabelMatches(left, right, key) : left.optionId === right.optionId
}

export const inChoiceMenu = (option: MenuOption, menu: ChoiceRule) => option.ruleRecord === menu.ruleRecord
