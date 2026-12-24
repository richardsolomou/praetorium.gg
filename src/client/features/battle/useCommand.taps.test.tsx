// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DOUBLE_TAP_MS, useCommand } from './useCommand'

const service = vi.hoisted(() => ({ submit: vi.fn() }))
const device = vi.hoisted(() => ({
  savedBattleAt: vi.fn(),
  predictedBattle: vi.fn(),
  saveWaitingPress: vi.fn(),
  forgetWaitingPress: vi.fn(),
}))
vi.mock('../../functions', () => service)
vi.mock('../../offline/battleFunctions', () => device)
const feel = vi.hoisted(() => vi.fn())
vi.mock('../../nativeBridge', () => ({ requestNativeHaptic: feel }))
vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {} } }))
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
const refused = vi.fn()
const screen = (seq: number) => ({ kind: 'battle', view: { seq } })
function Page() {
  const { send, pending } = useCommand('token', 4)
  return (
    <button disabled={pending} onClick={() => send({ kind: 'advance' }, { complete: (appended) => appended || refused() })}>
      End the phase
    </button>
  )
}
const button = () => document.querySelector('button')!
const tap = () => act(async () => button().click())

beforeEach(async () => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  const client = new QueryClient()
  client.setQueryData(['battle', 'token'], screen(4))
  device.savedBattleAt.mockResolvedValue({ workspace: {}, viewerId: 'alice' })
  // The service never answers here: what shows comes from this device.
  service.submit.mockReturnValue(new Promise(() => {}))
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>,
    ),
  )
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.useRealTimers()
})

it('greys the controls for a tap made before the last one shows, and takes taps again once it does', async () => {
  let show!: () => void
  device.predictedBattle.mockReturnValue(
    new Promise((resolve) => (show = () => resolve({ workspace: {}, viewerId: 'alice', screen: screen(5) }))),
  )
  await tap()
  expect(button().disabled).toBe(false)
  await tap()
  expect({ greyed: button().disabled, refused: refused.mock.calls.length, sent: service.submit.mock.calls.length }).toEqual({
    greyed: true,
    refused: 1,
    sent: 1,
  })
  await act(async () => show())
  await act(async () => vi.advanceTimersByTimeAsync(DOUBLE_TAP_MS))
  expect(button().disabled).toBe(false)
})

it.each([
  ['stays quiet for the second tap of a double tap', DOUBLE_TAP_MS - 50, 0],
  ['gives its refused feel for a tap made later', DOUBLE_TAP_MS + 50, 1],
])('%s', async (_, apart, felt) => {
  device.predictedBattle.mockReturnValue(new Promise(() => {}))
  const at = async (timeStamp: number) => {
    const click = new MouseEvent('click', { bubbles: true })
    Object.defineProperty(click, 'timeStamp', { value: timeStamp })
    await act(async () => void button().dispatchEvent(click))
  }
  await at(1_000)
  await at(1_000 + apart)
  expect({ greyed: button().disabled, felt: feel.mock.calls.length }).toEqual({ greyed: true, felt })
})
