// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { combatantDatasheetsQuery } from '../../queries'
import { RosterStatsDialog } from './RosterStatsDialog'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The server: each read of the comparison gets the answer standing at the time, or fails where there is none.
const server = vi.hoisted(() => ({ comparison: undefined as unknown }))
vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {} } }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  tournamentListComparison: async () => {
    if (server.comparison === undefined) throw new Error('The lists could not be read.')
    return server.comparison
  },
  gameReferences: async () => ({ secondaries: [], packs: [] }),
}))

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const spread = { min: 1, low: 2, high: 3, max: 4 }
const spreads = { units: spread, models: spread, wounds: spread, objectiveControl: spread }

it('recovers from a failed read, then compares with the lists measured so far until every list has its own figures', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const picks = [{ entryId: 'squad' }]
  const list = { catalogueId: 'cat', detachmentIds: [], picks, pickIndices: [0], inactivePicks: [] }
  client.setQueryData(combatantDatasheetsQuery(list).queryKey, [null])
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const step = (work: () => void, ms = 100) =>
    act(async () => {
      work()
      await vi.advanceTimersByTimeAsync(ms)
    })
  /** Long enough for the next poll, two seconds after the last, to be answered and drawn. */
  const answer = (comparison: object) => step(() => (server.comparison = comparison), 2_500)
  const text = () => document.querySelector('[data-roster-stats]')?.textContent ?? ''
  const compared = () => document.querySelector('[data-figure="units"]')?.textContent?.includes('Middle half of the lists') ?? false
  try {
    await step(() =>
      root.render(
        <QueryClientProvider client={client}>
          <RosterStatsDialog
            roster={{
              catalogueId: 'cat',
              detachments: [],
              offered: [],
              picks,
              unitNames: ['Squad'],
              factionName: 'Orks',
              limit: 2000,
              points: 2000,
              units: [],
              cards: [],
              embarks: null,
              drops: null,
            }}
            onTestTargets={() => {}}
            onClose={() => {}}
          />
        </QueryClientProvider>,
      ),
    )
    // The first read starts once the dialog has mounted.
    await step(() => {})
    expect(text()).toContain('could not be loaded')

    server.comparison = { lists: 12, waiting: 3, spreads: null }
    await step(() => [...document.querySelectorAll('button')].find((button) => button.textContent === 'Try again')!.click())
    expect(text()).toContain('Measuring 12 tournament lists to compare with, 9 done')
    expect(compared()).toBe(false)

    await answer({ lists: 12, waiting: 2, spreads })
    expect(text()).toContain('From 10 of 12 published top finishes for Orks at 2000 pts so far')
    expect(compared()).toBe(true)

    await answer({ lists: 12, waiting: 0, standIn: true, spreads })
    expect(text()).toContain('From 12 published top finishes for Orks at 2000 pts, legal today')

    // An earlier snapshot's figures give way to the fresh ones while the dialog stays open.
    const measured = { ...spreads, units: { ...spread, low: 7, high: 8, max: 9 } }
    await step(() => (server.comparison = { lists: 12, waiting: 0, standIn: false, spreads: measured }), 16_000)
    expect(text()).toContain('7–8')
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
  }
})
