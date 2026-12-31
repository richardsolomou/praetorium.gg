import { uniqueBy } from './collections'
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

/** A frozen copy without a record shares its menu with the first recorded copy of the exact old name. */
export function uniqueChoiceRules<T>(entries: readonly T[], identityOf: (entry: T) => ChoiceRule): T[] {
  const recorded = new Map<string, T>()
  for (const entry of entries) {
    const { rule, ruleRecord } = identityOf(entry)
    if (ruleRecord && !recorded.has(rule)) recorded.set(rule, entry)
  }
  return uniqueBy(
    entries.map((entry) => {
      const { rule, ruleRecord } = identityOf(entry)
      return ruleRecord ? entry : (recorded.get(rule) ?? entry)
    }),
    (entry) => choiceRuleKey(identityOf(entry)),
  )
}

/** An older client can save a newer value under the display name beside the record key. */
export function choiceOptionsFor<T>(picks: Readonly<Record<string, T>> | undefined, rule: ChoiceRule): T | undefined {
  if (!picks) return undefined
  const key = Object.keys(picks).findLast((name) => name === rule.ruleRecord || name === rule.rule)
  return key === undefined ? undefined : picks[key]
}
