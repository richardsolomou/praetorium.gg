import { z } from 'zod'
import { choiceTextKey } from './choiceRule'

export type ChoiceOption = { label: string; optionId?: string; ruleRecord?: string; aliases?: readonly string[] }
export type MenuOption = ChoiceOption & { ruleRecord: string; optionId: string }
export const menuOptionSchema = z.strictObject({
  label: z.string().regex(/\S/),
  optionId: z.string().regex(/\S/),
  ruleRecord: z.string().regex(/\S/),
})

/** The sole label fallback for options saved before the catalogue supplied identities. */
export function legacyOptionLabelMatches(option: ChoiceOption, saved: string, key = choiceTextKey): boolean {
  const wanted = key(saved)
  return [option.label, ...(option.aliases ?? [])].some((label) => key(label) === wanted)
}

/** Option IDs are local to the menu. Earlier choices may omit the already-matched menu's record. */
export function sameChoiceOption(left: ChoiceOption, right: ChoiceOption, key = choiceTextKey): boolean {
  if (left.ruleRecord && right.ruleRecord && left.ruleRecord !== right.ruleRecord) return false
  return right.optionId === undefined ? legacyOptionLabelMatches(left, right.label, key) : left.optionId === right.optionId
}
