// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LoadoutScoring } from '../../../core/combatLoadouts'
import { useLoadoutOdds, type LoadoutOdds } from './useLoadoutOdds'

const mocks = vi.hoisted(() => ({ createWorker: vi.fn() }))
vi.mock('./combatWorker', () => ({
  default: function CombatWorker() {
    return mocks.createWorker()
  },
}))

function worker() {
  return {
    onmessage: null as ((event: MessageEvent<LoadoutOdds>) => void) | null,
    onerror: null as (() => void) | null,
    onmessageerror: null as (() => void) | null,
    postMessage: vi.fn(),
    terminate: vi.fn(),
  }
}

const scoring = {
  sheet: { name: 'Unit', profiles: [], keywords: [] },
  models: 1,
  rules: [],
  opponent: { keywords: [], rules: [] },
  preferences: {},
  excluded: { ranged: [], melee: [] },
  phases: { ranged: null, melee: null },
} as unknown as LoadoutScoring
const space = { carriers: [], weapons: [], choices: [] }
const expected = { ranged: null, melee: null }
const odds: LoadoutOdds = { estimates: new Map(), profiles: new Map() }

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let found: LoadoutOdds | null
const keep = (current: LoadoutOdds | null) => void (found = current)
const Odds = ({ models, enabled }: { models: number; enabled: boolean }) => (
  keep(useLoadoutOdds({ space: enabled ? space : null, scoring: { ...scoring, models }, expected })),
  null
)
const render = (models = 1, enabled = true) => act(async () => root.render(createElement(Odds, { models, enabled })))
const answer = (current: ReturnType<typeof worker>, data: LoadoutOdds) =>
  act(async () => current.onmessage!(new MessageEvent<LoadoutOdds>('message', { data })))
const pass = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))

beforeEach(() => {
  mocks.createWorker.mockReset()
  // React's own scheduling stays real, so only the deadline is held.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  root = createRoot(document.createElement('div'))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
})

it('sends the current scoring request to its worker', async () => {
  const current = worker()
  mocks.createWorker.mockReturnValue(current)
  await render()
  expect(current.postMessage).toHaveBeenCalledWith({ kind: 'loadouts', space, scoring, expected })
})

it('settles a worker constructor failure as an error whose retry starts another', async () => {
  const next = worker()
  mocks.createWorker
    .mockImplementationOnce(() => {
      throw new Error('Worker unavailable')
    })
    .mockReturnValueOnce(next)
  await render()
  expect(found).toMatchObject({ error: expect.stringContaining('could not start'), updating: false })
  await act(async () => found!.retry!())
  expect(next.postMessage).toHaveBeenCalledOnce()
})

it.each([
  {
    failure: 'whose request could not be posted',
    error: 'could not start',
    prepare: (current: ReturnType<typeof worker>) =>
      current.postMessage.mockImplementation(() => {
        throw new Error('DataCloneError')
      }),
  },
  { failure: 'that fails', error: 'failed', fail: (current: ReturnType<typeof worker>) => act(async () => current.onerror!()) },
  { failure: 'that never answers', error: 'took too long', fail: () => pass(15_000) },
])('terminates a worker $failure and offers a retry', async ({ error, prepare, fail }) => {
  const current = worker()
  prepare?.(current)
  mocks.createWorker.mockReturnValue(current)
  await render()
  await fail?.(current)
  expect(found).toMatchObject({ error: expect.stringContaining(error), retry: expect.any(Function), updating: false })
  expect(current.terminate).toHaveBeenCalledOnce()
})

it('retries a timed out request and accepts its successful answer', async () => {
  const next = worker()
  mocks.createWorker.mockReturnValueOnce(worker()).mockReturnValueOnce(next)
  await render()
  await pass(15_000)
  await act(async () => found!.retry!())
  await answer(next, odds)
  expect(found).toEqual(odds)
})

it('keeps a previous answer marked as updating during an edit', async () => {
  const first = worker()
  mocks.createWorker.mockReturnValueOnce(first).mockReturnValueOnce(worker())
  await render()
  await answer(first, odds)
  await render(2)
  expect(found).toEqual({ ...odds, updating: true })
})

it.each([
  { late: 'answer', send: (first: ReturnType<typeof worker>) => first.onmessage?.(new MessageEvent('message', { data: odds })) },
  { late: 'execution error', send: (first: ReturnType<typeof worker>) => first.onerror?.() },
])('keeps a newer answer over a late $late from the worker an edit cancelled', async ({ send }) => {
  const first = worker()
  const next = worker()
  const newer = { ...odds, updating: false }
  mocks.createWorker.mockReturnValueOnce(first).mockReturnValueOnce(next)
  await render()
  await render(2)
  await answer(next, newer)
  await act(async () => send(first))
  expect(found).toEqual(newer)
})

it('does not expose a previous answer when alternative scoring is disabled', async () => {
  const current = worker()
  mocks.createWorker.mockReturnValue(current)
  await render()
  await answer(current, odds)
  await render(1, false)
  expect(found).toBeNull()
})

it('keeps prior odds stale after an edited request fails', async () => {
  const first = worker()
  const next = worker()
  mocks.createWorker.mockReturnValueOnce(first).mockReturnValueOnce(next)
  await render()
  await answer(first, odds)
  await render(2)
  await act(async () => next.onerror!())
  expect(found).toMatchObject({ ...odds, error: expect.stringContaining('failed'), updating: false })
})

it('leaves no deadline running after an answer or a cancellation', async () => {
  const first = worker()
  const idle = vi.getTimerCount()
  mocks.createWorker.mockReturnValueOnce(first).mockReturnValueOnce(worker())
  await render()
  await answer(first, odds)
  const answered = vi.getTimerCount()
  await render(2)
  await render(2, false)
  expect([answered, vi.getTimerCount()]).toEqual([idle, idle])
})
