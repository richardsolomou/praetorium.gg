// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { battleKey, meKey } from '../queries/queryKeys'
import { AppPersistence } from './AppPersistence'

const writeAppSnapshot = vi.hoisted(() => vi.fn(async (_snapshot: unknown) => {}))
vi.mock('./appStorage', async (importOriginal) => ({ ...(await importOriginal<object>()), writeAppSnapshot }))
vi.mock('@tanstack/react-router', async (importOriginal) => ({ ...(await importOriginal<object>()), useRouter: () => ({}) }))
// The first screen has settled; the refresh ten seconds later is another test's.
vi.mock('./background', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  afterInitialScreen: (_router: unknown, work: () => void, delayMs = 0) => {
    if (!delayMs) work()
    return () => {}
  },
}))
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let client: QueryClient
const tap = (seq: number) => client.setQueryData(battleKey('token'), { kind: 'battle', view: { seq } })
const savedSeq = () => {
  const { queries } = writeAppSnapshot.mock.lastCall![0] as { queries: { key: unknown[]; data: { view: { seq: number } } }[] }
  return queries.find((query) => query.key[0] === 'battle')?.data.view.seq
}

beforeEach(async () => {
  vi.useFakeTimers()
  client = new QueryClient()
  client.setQueryData(meKey(), { id: 'player' })
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <AppPersistence />
      </QueryClientProvider>,
    ),
  )
  await vi.advanceTimersByTimeAsync(1_000)
  writeAppSnapshot.mockClear()
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
})

it('saves the screens once for a run of battle taps, even one without a pause', async () => {
  for (let seq = 1; seq <= 10; seq++) {
    tap(seq)
    await vi.advanceTimersByTimeAsync(400)
  }
  expect(writeAppSnapshot).toHaveBeenCalledOnce()
})

it('saves the latest battle tap at once when the page hides', async () => {
  tap(1)
  window.dispatchEvent(new Event('pagehide'))
  await vi.advanceTimersByTimeAsync(0)
  expect(savedSeq()).toBe(1)
})
