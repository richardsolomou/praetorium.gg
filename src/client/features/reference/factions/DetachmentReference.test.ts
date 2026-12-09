import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type PropsWithChildren, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import {
  detachmentDetailQuery,
  ruleAbilitySummariesQuery,
  ruleCoreSummaryQuery,
  ruleSummariesQuery,
  ruleUnitsQuery,
} from '../../../queries/references'
import { CardSummary, DetachmentReference } from './DetachmentReference'
import type { RuleSummary } from '../../../../contracts/rules'

vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: PropsWithChildren) => createElement('a', null, children) }))

it('ends loading when an offered detachment has no reference result', () => {
  const client = new QueryClient()
  client.setQueryData(['detachment-detail', 'chapter', 'missing'], null)
  const markup = renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(DetachmentReference, { catalogueId: 'chapter', slug: 'missing' })),
  )

  expect(markup).toContain('Detachment reference unavailable')
})

it('shows a Stratagem the build has only in its app by its release’s summary', () => {
  const client = new QueryClient()
  const stratagem = {
    id: 'space-marines.stormlance-task-force.full-throttle',
    name: 'Full Throttle',
    cp: 2,
    type: 'Wargear',
    phases: [],
    turn: null,
    description: null,
  }
  const detailKey: readonly unknown[] = detachmentDetailQuery('cat', 'stormlance-task-force').queryKey
  client.setQueryData(detailKey, {
    name: 'Stormlance Task Force',
    points: null,
    dispositions: [],
    rules: [],
    enhancements: [],
    upgrades: [],
    stratagems: [stratagem],
    keywordRules: [],
  })
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {},
    aliases: {},
    abilities: { [stratagem.id]: { blocks: [{ paragraph: [{ text: 'Move further this turn.' }] }], questions: [] } },
  })
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(DetachmentReference, { catalogueId: 'cat', slug: 'stormlance-task-force' }),
    ),
  )
  expect(markup).toContain('Move further this turn.')
})

describe('a worded detachment card whose VS Data record its rules version does not publish', () => {
  const card = { name: 'Blood Tithe', description: '⟦2df30069:plain:47ec78527ac7a330⟧', vsDataId: 'world-eaters.unpublished' }
  const read = (client: QueryClient) =>
    renderToStaticMarkup(
      createElement(QueryClientProvider, { client }, createElement(CardSummary, { card, catalogueId: 'cat', rules: [] })),
    )
  const answered = (texts: Record<string, string[]>, records: Record<string, RuleSummary>) => {
    const client = new QueryClient()
    client.setQueryData(ruleUnitsQuery(null).queryKey, { units: {}, aliases: {}, abilities: {} })
    client.setQueryData(ruleSummariesQuery('2df30069').queryKey, { records, texts, entries: {} })
    client.setQueryData(ruleAbilitySummariesQuery().queryKey, {})
    client.setQueryData(ruleCoreSummaryQuery('core-rule:blood-tithe').queryKey, null)
    return client
  }

  it('waits on the record while its rules version is read', () => {
    expect(read(new QueryClient())).toContain('data-rule-summary-loading')
  })

  it('shows the summary its words name', () => {
    const tithe = { blocks: [{ paragraph: [{ text: 'Gain a Blood Tithe point.' }] }], questions: [] }
    expect(
      read(answered({ '47ec78527ac7a330': ['ability:world-eaters.blood-tithe'] }, { 'ability:world-eaters.blood-tithe': tithe })),
    ).toContain('Gain a Blood Tithe point.')
  })

  it('shows no placeholder where neither its record nor its words name a summary', () => {
    expect(read(answered({}, {}))).toBe('')
  })
})
