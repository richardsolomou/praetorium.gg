// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { webcrypto } from 'node:crypto'
import { posthog } from 'posthog-js'
import { ROSTER_TOO_LARGE, type RosterReview } from '../../../contracts/rosterAssessment'
import type { RosterPick } from '../../../core/roster'
import { CONNECTION_LOST_MESSAGE } from '../../networkErrors'
import { RosterGradesDialog } from './RosterGradesDialog'
import { RosterAssessment } from './RosterAssessment'

const { generate, read, queued } = vi.hoisted(() => ({ generate: vi.fn(), read: vi.fn(), queued: vi.fn() }))
vi.mock('@tanstack/react-router', () => ({ Link: () => null }))
vi.mock('../../functions', () => ({ readRosterAssessment: read, requestRosterAssessment: generate }))
vi.mock('../../offline/localRuntime', () => ({
  attemptLocalSync: async () => {},
  hasLocalChanges: queued,
  hasSyncableChanges: queued,
}))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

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

it('waits for the saved roster and says while the AI grades it before showing grades and advice', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('crypto', webcrypto)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const capture = vi.spyOn(posthog, 'capture').mockReturnValue(undefined)
  const client = new QueryClient()
  queued.mockResolvedValue(true)
  read.mockResolvedValue(null)
  let finish = () => {}
  generate.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () => {
          read.mockResolvedValue(saved)
          resolve(saved)
        }
      }),
  )
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <RosterGradesDialog
            open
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
      await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce())
      await vi.advanceTimersByTimeAsync(1)
    })
    // A fresh assessment can take a while, so the dialog says so instead of showing only placeholders.
    expect(dialog()?.querySelector('output')?.textContent).toContain('Grading this roster…')
    expect(dialog()?.querySelector('[aria-label="Scores"]')).toBeNull()

    await act(async () => {
      finish()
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
    expect(capture.mock.calls.filter(([event]) => event === 'roster_assessment_finished')).toEqual([
      ['roster_assessment_finished', { source: 'public', outcome: 'ready' }],
    ])
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
    capture.mockRestore()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

it.each(['outdated', 'failed'] as const)('reports an assessment that finishes %s without list or error details', async (outcome) => {
  vi.useFakeTimers()
  const root = createRoot(document.createElement('div'))
  const client = new QueryClient()
  const capture = vi.spyOn(posthog, 'capture').mockReturnValue(undefined)
  read.mockResolvedValue(idle)
  generate.mockReset()
  if (outcome === 'outdated') generate.mockResolvedValueOnce({ ...idle, waitingForSave: true })
  else generate.mockRejectedValueOnce(new Error('Private assessment failure'))
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <RosterAssessment source={{ source: 'winning-list', id: 'private-roster' }} ready>
            {() => null}
          </RosterAssessment>
        </QueryClientProvider>,
      )
    })
    await act(async () => {
      await vi.waitFor(() =>
        expect(capture.mock.calls.filter(([event]) => event === 'roster_assessment_finished')).toEqual([
          ['roster_assessment_finished', { source: 'winning-list', outcome }],
        ]),
      )
    })
  } finally {
    await act(async () => root.unmount())
    client.clear()
    capture.mockRestore()
    vi.useRealTimers()
  }
})

type FailedDialog = {
  text: () => string
  buttons: () => string[]
  settled: (shown: string) => Promise<void>
  edit: (picks: RosterPick[]) => Promise<void>
}

/** Opens the dialog on a synced roster with no grades yet, whose assessment request fails, then hands it to `check`. */
async function withFailedAssessment(
  failure: Error,
  afterwards: typeof idle | typeof saved,
  check: (dialog: FailedDialog) => Promise<void>,
) {
  vi.useFakeTimers()
  vi.stubGlobal('crypto', webcrypto)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const client = new QueryClient()
  queued.mockResolvedValue(false)
  read.mockReset().mockResolvedValue(idle)
  generate.mockReset().mockImplementation(async () => {
    read.mockResolvedValue(afterwards)
    throw failure
  })
  const render = (picks: RosterPick[]) =>
    root.render(
      <QueryClientProvider client={client}>
        <RosterGradesDialog
          open
          onClose={() => {}}
          assessment={{
            source: 'public',
            id: 'public-roster',
            roster: { catalogueId: 'army', detachmentIds: [], disposition: null, limit: 2000, picks },
          }}
        />
      </QueryClientProvider>,
    )
  const dialog = () => document.querySelector('[role="dialog"]')
  const text = () => dialog()?.textContent ?? ''
  try {
    await act(async () => render([{ entryId: 'squad' }]))
    await check({
      text,
      buttons: () => Array.from(dialog()?.querySelectorAll('button') ?? [], (button) => button.textContent),
      // Waits, on the fake clock, until `shown` is on screen and the dialog has stopped grading and checking for grades.
      settled: (shown) =>
        act(async () => {
          await vi.waitFor(() => {
            expect(text()).toContain(shown)
            expect(text()).not.toMatch(/Grading this roster|Checking for saved grades/)
          })
        }),
      edit: (picks) => act(async () => render(picks)),
    })
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
}

it('drops the connection error once the grades the dropped request asked for load', async () => {
  // The server finishes a long assessment after the browser gives up on it, so the refetch finds current grades.
  await withFailedAssessment(new TypeError('Failed to fetch'), saved, async (dialog) => {
    await dialog.settled(review.improvement)
    expect(dialog.text()).not.toContain(CONNECTION_LOST_MESSAGE)
  })
})

it('keeps a server failure in view beside the earlier grades it could not replace', async () => {
  // A failed one-time refresh leaves the server serving the earlier review as current.
  const failure = 'The AI provider did not answer.'
  await withFailedAssessment(new Error(failure), saved, async (dialog) => {
    await dialog.settled(review.improvement)
    expect(dialog.text()).toContain(failure)
  })
})

it('offers no retry for a roster too large to assess until the assessed roster changes', async () => {
  await withFailedAssessment(new Error(ROSTER_TOO_LARGE), idle, async (dialog) => {
    await dialog.settled(ROSTER_TOO_LARGE)
    expect(dialog.buttons()).not.toContain('Try again')
    // A nickname isn't assessed, so the same refusal still stands.
    await dialog.edit([{ entryId: 'squad', nickname: 'Vanguard' }])
    expect(dialog.buttons()).not.toContain('Try again')
    await dialog.edit([{ entryId: 'squad' }, { entryId: 'squad' }])
    expect(dialog.buttons()).toContain('Try again')
  })
})
