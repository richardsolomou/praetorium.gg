import { type PropsWithChildren, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import type { Datasheet } from '../../../contracts/catalogue'
import type { RuleSummaries, RuleSummary } from '../../../contracts/rules'
import { textToken } from '../../../core/sourceText'
import { abilityKeysNamed, summaryPlainText } from '../../../shared/ruleSummaries'
import type { VsDataUnits } from '../../../shared/vsData'
import type { SourcedRule } from '../../components/UnitFromVsData'
import {
  ruleAbilitySummariesQuery,
  ruleCoreSummaryQuery,
  ruleSummariesQuery,
  ruleUnitsQuery,
  textHomesQuery,
} from '../../queries/references'
import { usePrintedSummaries } from './RosterPrintPack'
import { datasheetPrintedRules, RosterPrintDatasheet } from './RosterPrintDatasheet'

// Summaries link to the core rules they name.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: PropsWithChildren) => createElement('a', null, children),
}))

const summaryOf = (text: string): RuleSummary => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })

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

  const cover = summaryOf('Cover improves the save.')
  const [first = '', ...rest] = abilityKeysNamed('Benefit of Cover').filter((key) => key.startsWith('core-rule:'))
  client.setQueryData(ruleCoreSummaryQuery(first).queryKey, cover)
  for (const key of rest) client.setQueryData(ruleCoreSummaryQuery(key).queryKey, null)

  expect({ before, after: render() }).toEqual({ before: '<p>waiting: asked</p>', after: '<p>ready: Cover improves the save.</p>' })
})

function PrintedSheet({ sheet }: { sheet: Datasheet }) {
  const printed = usePrintedSummaries(datasheetPrintedRules('cat', sheet))
  return createElement(
    'div',
    { 'data-settled': printed.settled },
    createElement(RosterPrintDatasheet, { sheet, catalogueId: 'cat', summaryOf: printed.summaryOf }),
  )
}

it('prints a datasheet’s abilities from the answers the pack waited for, not ones each asks for on its own', () => {
  // Two abilities' texts name a file a data update replaced: the pack asks where both strings live now in one question,
  // where each ability on its own would ask for its string alone, which has no answer yet.
  const [first, second] = ['1111111111111111', '2222222222222222']
  const ability = (name: string, hash: string) => ({
    id: name,
    name,
    description: textToken({ file: 'aaaaaaaa', transform: 'prose', hash }),
    kind: 'datasheet' as const,
  })
  const client = new QueryClient()
  client.setQueryData(ruleAbilitySummariesQuery().queryKey, {})
  client.setQueryData(ruleUnitsQuery(null).queryKey, { units: {}, abilities: {}, aliases: {} } satisfies VsDataUnits)
  client.setQueryData(ruleSummariesQuery('aaaaaaaa').queryKey, {
    records: {},
    texts: {},
    entries: {},
    replaced: true,
  } satisfies RuleSummaries)
  client.setQueryData(textHomesQuery([first, second]).queryKey, { [first]: 'bbbbbbbb', [second]: 'bbbbbbbb' })
  client.setQueryData(ruleSummariesQuery('bbbbbbbb').queryKey, {
    records: { 'core-ability:first': summaryOf('First rule.'), 'core-ability:second': summaryOf('Second rule.') },
    texts: { [first]: ['core-ability:first'], [second]: ['core-ability:second'] },
    entries: {},
  } satisfies RuleSummaries)
  const sheet = {
    id: 'sheet',
    slug: '',
    referenceRoute: null,
    name: 'Sheet',
    points: null,
    keywords: [],
    profiles: [],
    abilities: [ability('First', first), ability('Second', second)],
    composition: [],
    loadout: null,
    wargearOptions: [],
    baseSize: null,
    transport: null,
    costs: [],
    attachments: [],
    leaders: [],
    supporters: [],
    keywordRules: [],
  } satisfies Datasheet
  const shown = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(PrintedSheet, { sheet })))
  expect({
    settled: shown.includes('data-settled="true"'),
    loading: shown.includes('data-rule-summary-loading'),
    printed: ['First rule.', 'Second rule.'].filter((text) => shown.includes(text)),
  }).toEqual({ settled: true, loading: false, printed: ['First rule.', 'Second rule.'] })
})
