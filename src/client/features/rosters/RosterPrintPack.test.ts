import { type PropsWithChildren, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import type { RuleSummary } from '../../../contracts/rules'
import { textToken } from '../../../core/sourceText'
import { abilityKeysNamed, summaryPlainText } from '../../../shared/ruleSummaries'
import type { VsDataUnits } from '../../../shared/vsData'
import type { SourcedRule } from '../../components/UnitFromVsData'
import { ruleAbilitySummariesQuery, ruleCoreSummaryQuery, ruleUnitsQuery } from '../../queries/references'
import { RosterPrintPack, type RosterPrintInput, usePrintedSummaries } from './RosterPrintPack'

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

it('prints an army rule, and a rule a card’s glossary names, by its VS Data record, as their pages show them', () => {
  // Its words name a file that holds no record for them, so only the record the rule is finds its summary.
  const description = textToken({ file: 'aaaaaaaa', transform: 'prose', hash: '3333333333333333' })
  const input = {
    name: 'List',
    url: null,
    draft: false,
    catalogueId: 'cat',
    detachmentIds: [],
    limit: 1000,
    pointsBudget: null,
    picks: [],
    price: {
      revision: 'revision',
      points: 0,
      detachments: [],
      errors: [],
      unhandled: [],
      units: [],
    } as unknown as RosterPrintInput['price'],
    waivedRules: [],
    optionalRules: [],
    borrowedDetachmentId: null,
  } satisfies RosterPrintInput
  const pack = {
    faction: { displayName: 'Army', armyRules: [{ name: 'Waaagh!', description, vsDataId: 'orks.waaagh' }], detachments: [] },
    detachments: [],
    // A Detachment rule a Stratagem names, which no catalogue words: only its record says what it does.
    cards: {
      core: [],
      stratagems: [],
      written: [],
      keywordRules: [
        { name: 'Flow of Magic', description: '', vsDataId: 'host.flow' },
        { name: 'Waaagh!', description: '', vsDataId: 'orks.waaagh' },
      ],
    },
    groups: [],
  }
  const client = new QueryClient()
  client.setQueryData(['roster-print-pack', input], pack)
  client.setQueryData(ruleAbilitySummariesQuery().queryKey, {})
  client.setQueryData(ruleCoreSummaryQuery('core-rule:waaagh').queryKey, null)
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {},
    abilities: { 'orks.waaagh': summaryOf('Record rule.'), 'host.flow': summaryOf('Glossary record.') },
    aliases: {},
  } satisfies VsDataUnits)
  const shown = renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(RosterPrintPack, { input, onClose: () => {} })),
  )
  // Once, under the army rules: the appendix doesn't repeat a rule the pack prints in its own section.
  expect(shown.split('Record rule.').length - 1).toBe(1)
  expect(shown).toContain('Glossary record.')
})
