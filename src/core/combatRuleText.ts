import { RecentlyUsed, remember } from './collections'
import { combatKeywordPhraseMatches } from './combatKeywords'
import type { CombatRule, CombatRuleChoice } from './combatRules'
import { withoutFactionPrefix } from './name'
import { plainQuotes } from './text'

/** Without markup, typographic variants or the source's known misspellings. */
export const normalizeCombatText = (text: string) =>
  plainQuotes(text.replaceAll(/<[^>]*>|\*|\^|_/g, ''))
    .replaceAll(/[“”]/g, '"')
    .replaceAll(/\p{Pd}/gu, '-')
    .replaceAll(/\bunmodifed\b/gi, 'unmodified')
    .replaceAll(/\breroll\b/gi, 're-roll')
    .replaceAll(/\ba (unmodified|attack)\b/gi, 'an $1')
    .replaceAll(/\babilty\b/gi, 'ability')
    .replaceAll(/\babilties\b/gi, 'abilities')
    .replaceAll('▪', '■')
    .replaceAll(/\s+/g, ' ')
    .trim()

const textKeys = new RecentlyUsed<string, string>(5_000)
/** Rules are matched against their names on every attack a search builds, so each name is normalised once. */
export const combatTextKey = (text: string) => remember(textKeys, text, () => withoutFactionPrefix(normalizeCombatText(text)).toLowerCase())

/** The arrow marks a displayed mode. The rest of the mode's name belongs to the selector. */
export const combatWeaponNameKey = (name: string) => combatTextKey(name).replace(/^➤\s*/, '').replace(/^the /, '')

/** What a typed reading asks of its unit's keywords or those every model has. */
export type RuleQuestion = `covers:${string}` | `every:${string}` | `is:${string}`

export function ruleAnswers(rule: Pick<CombatRule, 'keywords' | 'partialKeywords'>): (question: RuleQuestion) => boolean {
  let known: string[] | undefined
  let everyModel: string[] | undefined
  return (question) => {
    known ??= (rule.keywords ?? []).map(combatTextKey)
    if (question.startsWith('is:')) return known.includes(question.slice(3))
    if (question.startsWith('covers:')) return combatKeywordPhraseMatches(question.slice(7), known)
    const partial = new Set((rule.partialKeywords ?? []).map(combatTextKey))
    everyModel ??= known.filter((keyword) => !partial.has(keyword))
    return combatKeywordPhraseMatches(question.slice(6), everyModel)
  }
}

/** Title case for a name the source prints in capitals, which reads as shouting in a list of choices. */
export const unshouted = (printed: string) =>
  printed === printed.toUpperCase()
    ? printed
        .toLowerCase()
        .replaceAll(/(^|[\s,-])(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toUpperCase())
        .replaceAll(/(?<=\s)(And|Of|The|To|In|On|For)(?=\s)/g, (word) => word.toLowerCase())
    : printed

export const battleOptionLabel = (option: string) => option.split(' and ').map(unshouted).join(' and ')

/** Settled by the list's attachments. */
export const LEADING_CONDITION = 'While leading a unit'
/** Stands for words the reader keeps to itself, as it does a clause quoting the rule. */
export const UNSTATED_CONDITION = 'Condition the rule states'
/** As a once-per-battle save. */
export const ACTIVATED_CONDITION = 'Ability activated'

/** A VS Data condition's kind and the short label it contributes to the reading. */
export type CombatChoiceCondition = { kind: string; label?: string }

export function choiceConditions(choice: CombatRuleChoice): readonly CombatChoiceCondition[] {
  return choice.conditionParts ?? legacyChoiceConditions(choice)
}

/** A stored reading without condition kinds can only supply the labels it saved. */
function legacyChoiceConditions({ label, option, units }: CombatRuleChoice): CombatChoiceCondition[] {
  return label.split(' · ').flatMap((part) => {
    if (!part.trim()) return []
    if (part === option) return [{ kind: 'option', label: part }]
    if (part === 'Active') return [{ kind: 'active', label: part }]
    if (part === LEADING_CONDITION) return [{ kind: 'leading', label: part }]
    if (part === ACTIVATED_CONDITION) return [{ kind: 'activated', label: part }]
    if (part === UNSTATED_CONDITION) return [{ kind: 'stated' }]
    if (units && part.startsWith('For ')) return [{ kind: 'for-units', label: part }]
    return [{ kind: 'stated', label: part }]
  })
}
