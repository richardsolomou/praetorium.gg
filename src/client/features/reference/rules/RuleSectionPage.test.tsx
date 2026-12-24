// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RuleSummary } from '../../../../contracts/rules'
import { ruleIndexQuery, ruleSectionQuery } from '../../../queries'
import { sentRulesKey } from '../../../queries/queryKeys'
import { RuleSectionPage } from './RuleSectionPage'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const said = (text: string): RuleSummary => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })
const summaries = { 'core-rule:move': said('Move up to M.'), 'core-rule:move-note': said('Not through walls.') }
// The server: the documents' summaries are answered once `answer` is let go, or refused once `refuse` is.
const server = vi.hoisted((): { answer: (records: unknown) => void; refuse: () => void } => ({ answer: () => {}, refuse: () => {} }))
const reveal = vi.hoisted(() => vi.fn())
vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {} } }))
vi.mock('../BackLink', () => ({ BackLink: () => null }))
vi.mock('../../../hashTarget', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hashTarget')>()),
  revealHashTarget: reveal,
}))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ children }: { children: ReactNode }) => <a href="/rules">{children}</a>,
  useLocation: () => 'move',
}))
vi.mock('../../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../functions')>()),
  ruleSummaryRecords: () =>
    new Promise((resolve, reject) => {
      server.answer = resolve
      server.refuse = () => reject(new Error('The rules could not be read.'))
    }),
}))

beforeEach(() => {
  vi.useFakeTimers()
  reveal.mockClear()
})
afterEach(() => vi.useRealTimers())

async function openSection(sent?: Record<string, RuleSummary>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const rule = { formerAnchors: [], code: null, cost: null }
  const entry = {
    ...rule,
    id: 'move',
    anchor: 'move',
    title: 'Moving',
    clarifications: [{ ...rule, id: 'move-note', anchor: 'note', title: 'Walls' }],
  }
  const document_ = { slug: 'core-rules', title: 'Core Rules' }
  client.setQueryData(ruleIndexQuery().queryKey, { documents: [{ ...document_, sections: [] }] } as never)
  client.setQueryData(ruleSectionQuery('core-rules', 'moving').queryKey, {
    document: document_,
    section: { id: 'moving', slug: 'moving', title: 'Moving', entries: [entry] },
  } as never)
  if (sent) client.setQueryData(sentRulesKey(null), sent)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const step = (work: () => void) =>
    act(async () => {
      work()
      await vi.advanceTimersByTimeAsync(100)
    })
  await step(() =>
    root.render(
      <QueryClientProvider client={client}>
        <RuleSectionPage documentId="core-rules" sectionId="moving" />
      </QueryClientProvider>,
    ),
  )
  return {
    step,
    outlines: () => container.querySelectorAll('[data-rule-summary-loading]').length,
    texts: () => [...container.querySelectorAll('[data-rule-summary]')].map((text) => text.textContent),
    close: async () => {
      await act(async () => root.unmount())
      client.clear()
      container.remove()
    },
  }
}
const both = ['Move up to M.', 'Not through walls.']

it('shows the text it was sent with and brings the address’s rule into view before the summaries are read', async () => {
  const page = await openSection(summaries)
  try {
    expect([page.outlines(), page.texts(), reveal.mock.calls]).toEqual([0, both, [['move']]])
    await page.step(() => server.refuse())
    expect([page.outlines(), page.texts()]).toEqual([0, both])
  } finally {
    await page.close()
  }
})

it.each([
  ['nothing', undefined],
  ['only some of its rules', { 'core-rule:move': summaries['core-rule:move'] }],
])('waits for the summaries to bring the rule into view where it was sent %s', async (_, sent) => {
  const page = await openSection(sent)
  try {
    expect([page.outlines(), reveal.mock.calls]).toEqual([sent ? 0 : 1, []])
    await page.step(() => server.answer({ records: summaries, texts: {}, entries: {} }))
    expect([page.outlines(), page.texts(), reveal.mock.calls]).toEqual([0, both, [['move']]])
  } finally {
    await page.close()
  }
})
