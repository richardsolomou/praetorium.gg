import { useQueries, useQuery } from '@tanstack/react-query'
import { MISSION_SUMMARIES, RULE_SUMMARIES, type RuleSummaries, type RuleSummary } from '../contracts/rules'
import { TEXT_HOMES_MAX } from '../contracts/schemas'
import { chunks } from '../core/collections'
import { keywordRecordKey, type ProfileKeyword, profileKeywords } from '../core/datasheet'
import { abilityKeysNamed, recordsPrinting, tokensAtHome, wholeRuleTokens } from '../shared/ruleSummaries'
import { ruleAbilitySummariesQuery, ruleCoreSummaryQuery, ruleSummariesQuery, textHomesQuery } from './queries/references'

const unique = <T>(values: readonly T[]) => [...new Set(values)]

/**
 * The VS Data summaries of the rules these texts print, and whether any is still being asked. A token naming a file a
 * data update replaced, as an older battle's or saved reminder's does, reads the summary from the file its string
 * lives in now.
 */
export function useRuleSummaries(texts: readonly string[]) {
  const tokens = texts.flatMap(wholeRuleTokens)
  const own = unique(tokens.map((token) => token.file))
  const ownAnswers = useQueries({ queries: own.map(ruleSummariesQuery) })
  const ofFile = new Map<string, RuleSummaries | undefined>(own.map((file, at) => [file, ownAnswers[at]?.data]))
  const hashes = unique(tokens.filter((token) => ofFile.get(token.file)?.replaced).map((token) => token.hash)).toSorted()
  // The server answers so many hashes at a time, so a whole roster's are asked in batches and read as one answer.
  const batches = useQueries({ queries: chunks(hashes, TEXT_HOMES_MAX).map((batch) => textHomesQuery(batch)) })
  const homes = batches.some((batch) => batch.data)
    ? Object.fromEntries(batches.flatMap((batch) => Object.entries(batch.data ?? {})))
    : undefined
  const homeFiles = unique(tokensAtHome(tokens, ofFile, homes).map((token) => token.file)).filter((file) => !ofFile.has(file))
  const homeAnswers = useQueries({ queries: homeFiles.map(ruleSummariesQuery) })
  for (const [at, file] of homeFiles.entries()) ofFile.set(file, homeAnswers[at]?.data)
  const pending =
    ownAnswers.some((answer) => answer.isPending) ||
    batches.some((batch) => batch.isPending) ||
    homeAnswers.some((answer) => answer.isPending)
  const recordsOf = (text: string) => {
    const named = wholeRuleTokens(text)
    return named.length ? recordsPrinting(tokensAtHome(named, ofFile, homes), ofFile) : []
  }
  return { pending, recordsOf, summaryOf: (text: string): RuleSummary | null => recordsOf(text)[0]?.summary ?? null }
}

type MissionKind = 'mission-card' | 'mission-award' | 'mission-action' | 'mission-twist'

/** The VS Data summary of a mission card, award, action or twist, by its kind and ID, and whether it is still loading. */
export function useMissionSummary(kind: MissionKind, id: string | undefined) {
  const { data, isPending } = useQuery({ ...ruleSummariesQuery(MISSION_SUMMARIES), enabled: Boolean(id) })
  if (!id) return { summary: null, pending: false }
  return { summary: data?.records[`${kind}:${id}`] ?? null, pending: isPending }
}

/** Whether the summaries of every rule these texts print have been asked for and answered, so a printout can wait for them. */
export const useRuleSummariesSettled = (texts: readonly string[]) => !useRuleSummaries(texts).pending

/**
 * The summaries of the rules documents' rules and clarifications, by VS Data id, and whether they have been answered, as
 * they lengthen the page they arrive on.
 */
export function useRuleEntrySummaries() {
  const { data, isFetched } = useQuery(ruleSummariesQuery(RULE_SUMMARIES))
  return { settled: isFetched, summaryOf: (rule: string): RuleSummary | undefined => data?.records[`core-rule:${rule}`] }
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
