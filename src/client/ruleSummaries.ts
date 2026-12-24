import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { MISSION_SUMMARIES, RULE_SUMMARIES, type RuleSummary } from '../contracts/rules'
import { keywordRecordKey, type ProfileKeyword, profileKeywords } from '../core/datasheet'
import { abilityKeysNamed } from '../shared/ruleSummaries'
import { sentRulesKey } from './queries/queryKeys'
import { ruleAbilitySummariesQuery, ruleCoreSummaryQuery, ruleSummariesQuery } from './queries/references'

const unique = <T>(values: readonly T[]) => [...new Set(values)]

type MissionKind = 'mission-card' | 'mission-award' | 'mission-action' | 'mission-twist'

/** The VS Data summary of a mission card, award, action or twist, by its kind and ID, and whether it is still loading. */
export function useMissionSummary(kind: MissionKind, id: string | undefined) {
  const { data, isPending } = useQuery({ ...ruleSummariesQuery(MISSION_SUMMARIES), enabled: Boolean(id) })
  if (!id) return { summary: null, pending: false }
  return { summary: data?.records[`${kind}:${id}`] ?? null, pending: isPending }
}

/** The rule summaries this page was sent with, which stand in for the answer they are part of until it is read. */
export const useSentRules = (edition: string | null) =>
  useQueryClient().getQueryData<Readonly<Record<string, RuleSummary>>>(sentRulesKey(edition))

/**
 * The summaries of the rules documents' rules and clarifications, by VS Data id, and whether they have been answered, as
 * they lengthen the page they arrive on. A page sent with every one of `rules` has them from its first frame.
 */
export function useRuleEntrySummaries(rules: readonly string[]) {
  const { data, isFetched } = useQuery(ruleSummariesQuery(RULE_SUMMARIES))
  const sent = useSentRules(null)
  const summaryOf = (rule: string): RuleSummary | undefined => (data?.records ?? sent)?.[`core-rule:${rule}`]
  return { settled: isFetched || (rules.length > 0 && rules.every(summaryOf)), summaryOf }
}

/**
 * The summary of the weapon or core ability a keyword names, by its name read as one record (`keywordRecordKey`):
 * undefined while asked for, null where VS Data has no such ability. Kept for callers that hold only a name.
 */
export function useKeywordSummary(name: string): RuleSummary | null | undefined {
  const { data, isPending } = useQuery(ruleAbilitySummariesQuery())
  if (!data) return isPending ? undefined : null
  const key = keywordRecordKey(name, (candidate) => Boolean(data[candidate]))
  return key ? (data[key] ?? null) : null
}

/**
 * Each keyword a weapon profile prints, with the VS Data ability it is by `kind:id` (`profileKeywords`), so its tooltip
 * reads that record exactly; every key is null until the abilities are answered, and stays null where VS Data has none.
 */
export function useProfileKeywords(value: string): ProfileKeyword[] {
  const { data } = useQuery(ruleAbilitySummariesQuery())
  return profileKeywords(value, (key) => Boolean(data?.[key]))
}

/**
 * The VS Data core keyword each unit keyword is, by `core-keyword:id` (`keywordRecordKey`), whose summary its chip reads,
 * granted or printed: null until the abilities are answered, and where VS Data has none.
 * Only a core keyword, as a unit's keyword can be its name, as Sicarian Infiltrators' INFILTRATORS, which no ability is.
 */
export function useUnitKeywordRecord(): (keyword: string) => string | null {
  const { data } = useQuery(ruleAbilitySummariesQuery())
  return (keyword) => keywordRecordKey(keyword, (key) => key.startsWith('core-keyword:') && Boolean(data?.[key]))
}

type AbilityAsked = { key: string } | { name: string }

/**
 * The summary of a weapon or core ability, by its `kind:id` or, for a keyword, by its name, and failing that of the whole
 * core rule of that name, as a granted Benefit of Cover is: undefined while it is asked for, null where VS Data has none.
 */
export function useAbilitySummary(ability: AbilityAsked | null): RuleSummary | null | undefined {
  const summaryOf = useAbilitySummaries(ability ? [ability] : [])
  return ability ? summaryOf(ability) : null
}

/** `useAbilitySummary` for each of `abilities`, asked together. */
export function useAbilitySummaries(abilities: readonly AbilityAsked[]) {
  const { data, isPending } = useQuery({ ...ruleAbilitySummariesQuery(), enabled: abilities.length > 0 })
  const keysOf = (ability: AbilityAsked) => ('name' in ability ? abilityKeysNamed(ability.name) : [])
  const named = (ability: AbilityAsked) =>
    data &&
    keysOf(ability)
      .map((key) => data[key])
      .find(Boolean)
  // Only asked once no ability summary answers, as most names are abilities and the core rules are many.
  const coreKeys = (ability: AbilityAsked) => keysOf(ability).filter((key) => key.startsWith('core-rule:'))
  const asked = data ? unique(abilities.filter((ability) => !named(ability)).flatMap(coreKeys)) : []
  const answers = useQueries({ queries: asked.map(ruleCoreSummaryQuery) })
  const coreRule = new Map(asked.map((key, at) => [key, answers[at]]))
  return (ability: AbilityAsked): RuleSummary | null | undefined => {
    if (!data) return isPending ? undefined : null
    if ('key' in ability) return data[ability.key] ?? null
    const found = named(ability)
    if (found) return found
    const core = coreKeys(ability).map((key) => coreRule.get(key))
    if (core.some((answer) => !answer || answer.isPending)) return undefined
    return core.map((answer) => answer?.data).find(Boolean) ?? null
  }
}
