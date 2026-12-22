// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BattleView } from '../../../core/battleView'
import { scoringMoment } from '../../../core/scoringDraft'
import { writeStoredValue } from '../../storedValue'

const saveScoringDraft = vi.hoisted(() => vi.fn())
vi.mock('../../functions', () => ({ saveScoringDraft, scoringDrafts: vi.fn() }))

import { useScoringDrafts } from './scoringDrafts'
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const moment = scoringMoment({
  status: 'playing',
  momentSeq: 3,
  activePlayerId: 'p1',
  phase: 'command',
  scoringAcknowledged: false,
  pendingSettlement: null,
})!
const pressed = (answers: Record<string, number[]>) => ({ moment, playerId: 'p1', answers })
const sent = () => saveScoringDraft.mock.calls.map(([{ data }]) => data.draft.answers)

let drafts: ReturnType<typeof useScoringDrafts>
let root: Root
let token = 0

// Each test gets its own battle, so a press stored by one never reaches the next.
const seat = async (stored?: ReturnType<typeof pressed>) => {
  const view = {
    token: `battle-${++token}`,
    viewerId: 'p1',
    players: [{ isViewer: true }],
    refereeing: false,
    status: 'playing',
    momentSeq: 3,
    activePlayerId: 'p1',
    phase: 'command',
    scoringAcknowledged: false,
    settlementPlayerId: null,
    advanceRequested: false,
  } as unknown as BattleView
  if (stored) writeStoredValue(`praetorium:scoring-draft:p1:${view.token}`, JSON.stringify(stored))
  const client = new QueryClient()
  const Seated = () => ((drafts = useScoringDrafts(view)), null)
  root = createRoot(document.createElement('div'))
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(Seated))))
}

const turnVisible = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')))
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
  vi.useFakeTimers()
  saveScoringDraft.mockReset()
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
})

afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
})

describe('a scoring press that failed to send', () => {
  it('is sent again when the page comes back to the foreground', async () => {
    saveScoringDraft.mockRejectedValueOnce(new TypeError('Load failed')).mockResolvedValue({ outcome: 'saved', updatedAt: 1 })
    await seat(pressed({ primary: [1] }))
    await wait(0)
    expect(sent()).toEqual([{ primary: [1] }])

    await turnVisible()
    expect(sent()).toEqual([{ primary: [1] }, { primary: [1] }])
  })

  it('leaves no later press waiting when the page came back while the failed one was on its way', async () => {
    let fail!: (error: Error) => void
    saveScoringDraft
      .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
      .mockResolvedValue({ outcome: 'saved', updatedAt: 1 })
    await seat(pressed({ primary: [1] }))
    await wait(0)

    await act(async () => drafts.save('p1', { primary: [1, 2] }))
    await turnVisible()
    await act(async () => fail(new TypeError('Load failed')))

    // Past the press's own delay, which the resume cut short.
    await wait(600)
    expect(sent()).toEqual([{ primary: [1] }, { primary: [1, 2] }])
  })
})

describe('a scoring press made while an earlier one was on its way', () => {
  it('is sent after the earlier send succeeds', async () => {
    let save!: (result: unknown) => void
    saveScoringDraft
      .mockImplementationOnce(() => new Promise((resolve) => (save = resolve)))
      .mockResolvedValue({ outcome: 'saved', updatedAt: 2 })
    await seat()
    await act(async () => drafts.save('p1', { primary: [1] }))
    await wait(600)

    // Its own delay runs out while the first send is still on its way, so only the reschedule sends it.
    await act(async () => drafts.save('p1', { primary: [1, 2] }))
    await wait(600)
    await act(async () => save({ outcome: 'saved', updatedAt: 1 }))
    expect(drafts.answers('p1')).toEqual({ primary: [1, 2] })

    await wait(600)
    expect(sent()).toEqual([{ primary: [1] }, { primary: [1, 2] }])
  })

  it('arms no retry once the battle has closed', async () => {
    let save!: (result: unknown) => void
    saveScoringDraft.mockImplementationOnce(() => new Promise((resolve) => (save = resolve)))
    await seat()
    await act(async () => drafts.save('p1', { primary: [1] }))
    await wait(600)
    await act(async () => drafts.save('p1', { primary: [1, 2] }))

    await act(async () => root.unmount())
    await act(async () => save({ outcome: 'saved', updatedAt: 1 }))
    // Well past any retry: the newer press stays stored for the next visit instead.
    await wait(6000)
    expect(sent()).toEqual([{ primary: [1] }])
  })
})
