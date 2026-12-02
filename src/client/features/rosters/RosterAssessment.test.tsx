// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { webcrypto } from 'node:crypto'
import type { RosterReview } from '../../../contracts/rosterAssessment'
import { RosterGradesDialog } from './RosterGradesDialog'

const { generate, read, queued } = vi.hoisted(() => ({ generate: vi.fn(), read: vi.fn(), queued: vi.fn() }))
vi.mock('@tanstack/react-router', () => ({ Link: () => null }))
vi.mock('../../functions', () => ({ readRosterAssessment: read, requestRosterAssessment: generate }))
vi.mock('../../offline/localRuntime', () => ({
  attemptLocalSync: async () => {},
  hasLocalChanges: queued,
  hasSyncableChanges: queued,
}))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('waits for the saved roster before automatically showing AI grades and advice', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('crypto', webcrypto)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const client = new QueryClient()
  const key = ['roster-assessment', 2, 'public', 'public-roster']
  const idle = { review: null, current: false, waitingForSave: false, quotaSpent: false }
  const category = {
    score: 70,
    insight: 'The roster covers this job.',
    evidence: 'roster' as const,
    measures: [{ score: 70, label: 'Job coverage', detail: 'Keep a unit in range.', evidence: 'roster' as const }],
  }
  const review = {
    overall: 70,
    plan: 'Hold the centre.',
    improvement: 'Keep one unit back to cover the home objective.',
    categories: { control: category, mobility: category, damage: { ...category, score: null }, durability: category, resilience: category },
  } satisfies RosterReview
  const saved = { ...idle, review, current: true }
  queued.mockResolvedValue(true)
  read.mockResolvedValue(null)
  generate.mockImplementation(async () => {
    read.mockResolvedValue(saved)
    return saved
  })
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <RosterGradesDialog
            open
            name="Public roster"
            onClose={() => {}}
            assessment={{
              source: 'public',
              id: 'public-roster',
              roster: { catalogueId: 'army', detachmentIds: [], disposition: null, limit: 2000, picks: [{ entryId: 'squad' }] },
            }}
          />
        </QueryClientProvider>,
      )
    })
    await act(async () => {
      await vi.waitFor(() => expect(client.getQueryData(key)).toMatchObject({ waitingForSave: true }))
      await vi.advanceTimersByTimeAsync(1)
    })
    const dialog = () => document.querySelector('[role="dialog"]')
    expect(dialog()?.textContent).toContain('Waiting for this roster version to finish saving.')
    expect(dialog()?.querySelector('[aria-label="Scores"]')).toBeNull()

    queued.mockResolvedValue(false)
    read.mockResolvedValue(idle)
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['roster-assessment'] })
      await vi.advanceTimersByTimeAsync(0)
    })
    await act(async () => {
      await vi.waitFor(() => expect(client.getQueryData(key)).toMatchObject({ current: true, review }))
      await vi.advanceTimersByTimeAsync(1)
    })
    const scores = dialog()?.querySelector('[aria-label="Scores"]')
    expect(scores?.textContent).toContain('70 out of 100, grade B')
    const gauges = Array.from(scores?.querySelector('[aria-label="Categories"]')?.children ?? [])
    expect(gauges).toHaveLength(5)
    expect(gauges.find((gauge) => gauge.textContent.includes('Damage'))?.textContent).toContain('Not scored')
    expect(gauges.find((gauge) => gauge.textContent.includes('Plan resilience'))?.textContent).toContain('70 out of 100, grade B')
    expect(dialog()?.querySelector('[aria-label="What to work on"]')?.textContent).toContain(review.improvement)
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
