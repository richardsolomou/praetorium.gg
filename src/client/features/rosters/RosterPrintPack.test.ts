import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import type { RuleSummary } from '../../../contracts/rules'
import { abilityKeysNamed, summaryPlainText } from '../../../shared/ruleSummaries'
import type { SourcedRule } from '../../components/UnitFromVsData'
import { ruleAbilitySummariesQuery, ruleCoreSummaryQuery } from '../../queries/references'
import { usePrintedSummaries } from './RosterPrintPack'

function Printed({ rules }: { rules: SourcedRule[] }) {
  const { summaries, settled } = usePrintedSummaries(rules)
  const shown = summaries.map((summary) => (summary === undefined ? 'asked' : summary ? summaryPlainText(summary) : 'none'))
  return createElement('p', null, `${settled ? 'ready' : 'waiting'}: ${shown.join(' | ')}`)
}

it('waits for the whole core rule a rule with no text of its own falls back to before the pack prints', () => {
  const client = new QueryClient()
  // No weapon or core ability has the rule's name, so it reads the whole core rule of that name, which is slower to come.
  client.setQueryData(ruleAbilitySummariesQuery().queryKey, {})
  const rules: SourcedRule[] = [{ text: '', owner: null, name: 'Benefit of Cover' }]
  const render = () => renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Printed, { rules })))
  const before = render()

  const cover: RuleSummary = { blocks: [{ paragraph: [{ text: 'Cover improves the save.' }] }], questions: [] }
  const [first = '', ...rest] = abilityKeysNamed('Benefit of Cover').filter((key) => key.startsWith('core-rule:'))
  client.setQueryData(ruleCoreSummaryQuery(first).queryKey, cover)
  for (const key of rest) client.setQueryData(ruleCoreSummaryQuery(key).queryKey, null)

  expect({ before, after: render() }).toEqual({ before: '<p>waiting: asked</p>', after: '<p>ready: Cover improves the save.</p>' })
})
