// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { combatantDatasheetsQuery, detachmentDetailQuery, detachmentRulesQuery } from '../../queries'
import { PhaseSheetDialog } from './PhaseSheetDialog'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The server: the detachment rule's faction is answered once `answer` is let go, or refused once `refuse` is.
const server = vi.hoisted(() => ({ answer: () => {}, refuse: () => {}, asked: [] as unknown[] }))
vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {} } }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  ruleUnits: ({ data }: { data: unknown }) => {
    server.asked.push(data)
    return new Promise((resolve, reject) => {
      server.answer = () =>
        resolve({
          units: {},
          aliases: {},
          abilities: { 'host.warhost.fury': { blocks: [{ paragraph: [{ text: 'Strike harder.' }] }], questions: [] } },
        })
      server.refuse = () => reject(new Error('The rules could not be read.'))
    })
  },
}))

beforeEach(() => {
  vi.useFakeTimers()
  server.asked = []
})
afterEach(() => vi.useRealTimers())

async function openSheet() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const list = { catalogueId: 'cat', detachmentIds: ['warhost'], picks: [], pickIndices: [], inactivePicks: [] }
  client.setQueryData(combatantDatasheetsQuery(list).queryKey, [])
  client.setQueryData(detachmentRulesQuery('cat', ['Warhost'], [], ['warhost']).queryKey, {
    dataslate: null,
    stratagems: [],
    core: [],
    written: [],
    keywordRules: [],
  })
  client.setQueryData(detachmentDetailQuery('cat', 'warhost').queryKey, {
    name: 'Warhost',
    points: 1,
    dispositions: [],
    rules: [{ name: 'Fury', description: null, vsDataId: 'host.warhost.fury' }],
    enhancements: [],
    upgrades: [],
    stratagems: [],
    keywordRules: [],
    attribution: '',
  })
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
        <PhaseSheetDialog
          roster={{
            catalogueId: 'cat',
            detachments: [{ id: 'warhost', name: 'Warhost' }],
            offered: [{ id: 'warhost', slug: 'warhost' }],
            picks: [],
            unitNames: [],
          }}
          onPrint={() => {}}
          onClose={() => {}}
        />
      </QueryClientProvider>,
    ),
  )
  return {
    step,
    loading: () => document.querySelector('[aria-label="Loading phase sheet"]') !== null,
    close: async () => {
      await act(async () => root.unmount())
      client.clear()
      container.remove()
    },
  }
}

it.each(['answer', 'refuse'] as const)('opens once a detachment rule’s faction is read, or could not be: %s', async (end) => {
  const sheet = await openSheet()
  try {
    expect(server.asked).toEqual([{ edition: null, part: 'host' }])
    expect(sheet.loading()).toBe(true)
    await sheet.step(() => server[end]())
    expect(sheet.loading()).toBe(false)
    expect(document.body.textContent).toContain('Fury')
  } finally {
    await sheet.close()
  }
})
