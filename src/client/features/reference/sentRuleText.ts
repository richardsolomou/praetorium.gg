import type { QueryClient } from '@tanstack/react-query'
import { offlineSummaries } from '../../../contracts/offlineReference'
import { RULE_SUMMARIES, type RuleSection, type RuleSummary } from '../../../contracts/rules'
import { catalogueEditionId } from '../../../core/catalogueEdition'
import { ruleSummaryRecords, ruleUnits } from '../../functions'
import { sentRulesKey } from '../../queries/queryKeys'

/** How long the server waits for the text before leaving it to the browser. */
const TEXT_BUDGET_MS = 500

/**
 * Sends the summaries a page shows with the page, so its text is in the first frame. Only a page the server draws sends
 * any: a move within the app, and a page left without them, reads them as it opens. The page still reads the answer they
 * are part of (`useVsDataSummaries`, `useRuleEntrySummaries`), so nothing on it is older than it would have been.
 */
async function send(queryClient: QueryClient, edition: string | null, read: Promise<Record<string, RuleSummary>>) {
  const late = new Promise<null>((resolve) => setTimeout(resolve, TEXT_BUDGET_MS, null))
  const summaries = await Promise.race([read.catch(() => null), late])
  // The page then loads its text itself, so nothing else says how often it goes out without it.
  if (!summaries) console.warn({ event: 'rule_text_left_to_browser', edition })
  else if (Object.keys(summaries).length) queryClient.setQueryData(sentRulesKey(edition), offlineSummaries(summaries))
}

const found = (ids: readonly (string | undefined)[], summaryOf: (id: string) => RuleSummary | undefined) =>
  Object.fromEntries(ids.flatMap((id) => (id && summaryOf(id) ? [[id, summaryOf(id)!] as const] : [])))

/** The summaries of these VS Data abilities, as a page in the rules version of `catalogueId` shows them. */
export async function sendAbilityText(queryClient: QueryClient, catalogueId: string, ids: readonly (string | undefined)[]) {
  if (!import.meta.env.SSR) return
  const edition = catalogueEditionId(catalogueId)
  const read = async () => {
    // Read in process, the whole answer is the one the server already holds, so nothing is copied to pick from it.
    const own = await ruleUnits({ data: { edition } })
    const current = edition === null ? own : await ruleUnits({ data: { edition: null } })
    return found(ids, (id) => own.abilities[id] ?? current.abilities[id])
  }
  await send(queryClient, edition, read())
}

/** The rules of one section of a rules document, and the clarifications of each. */
export const sectionRuleIds = (section: Pick<RuleSection, 'entries'>) =>
  section.entries.flatMap((entry) => [entry.id, ...entry.clarifications.map((clarification) => clarification.id)])

export async function sendSectionText(queryClient: QueryClient, section: RuleSection) {
  if (!import.meta.env.SSR) return
  const read = async () => {
    const { records } = await ruleSummaryRecords({ data: { file: RULE_SUMMARIES } })
    return found(
      sectionRuleIds(section).map((id) => `core-rule:${id}`),
      (key) => records[key],
    )
  }
  await send(queryClient, null, read())
}
