import { foldedText } from './text'

/** A displayed rule name with the VS Data `kind:id`, when the record is known. */
export type ChoiceRule = { rule: string; ruleRecord?: string }
export type ChoiceRuleLookup = ChoiceRule | string

export const choiceTextKey = (name: string) => foldedText(name).replaceAll(/\s+/g, ' ').trim()

/** The sole name fallback for older records, picks and commands that did not carry a VS Data key. */
export function sameChoiceRule(left: ChoiceRuleLookup, right: ChoiceRuleLookup, nameKey = choiceTextKey): boolean {
  const given = typeof left === 'string' ? { rule: left } : left
  const wanted = typeof right === 'string' ? { rule: right } : right
  return given.ruleRecord !== undefined && wanted.ruleRecord !== undefined
    ? given.ruleRecord === wanted.ruleRecord
    : nameKey(given.rule) === nameKey(wanted.rule)
}

export const exactChoiceName = (name: string) => name

export function combatChoiceRule({
  name,
  vsDataId,
  choiceRuleRecord,
}: {
  name: string
  vsDataId?: string
  choiceRuleRecord?: string
}): ChoiceRule {
  const record = choiceRuleRecord ?? (vsDataId ? `ability:${vsDataId}` : undefined)
  return { rule: name, ...(record ? { ruleRecord: record } : {}) }
}

export const choiceRuleKey = ({ rule, ruleRecord }: ChoiceRule) => ruleRecord ?? rule

/** Pick maps saved before record keys used the displayed name. */
export function choiceOptionsFor<T>(picks: Readonly<Record<string, T>> | undefined, rule: ChoiceRule): T | undefined {
  return picks?.[choiceRuleKey(rule)] ?? picks?.[rule.rule]
}
