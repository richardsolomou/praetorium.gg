// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
let client: QueryClient
const refused = vi.fn()
const screen = (seq: number) => ({ kind: 'battle', view: { seq } })
function Page() {
  const { send, pending } = useCommand('token', 4)
  return (
    <>
      <button disabled={pending} onClick={() => send({ kind: 'advance' }, { complete: (appended) => appended || refused() })}>
        End the phase
      </button>
      <button data-enabled onClick={() => send({ kind: 'advance' })}>
        A control not yet disabled
      </button>
      <button data-score onClick={() => send({ kind: 'score', category: 'primary', delta: 1 }, { blocking: false })}>
        More VP
      </button>
    </>
  )
}
const button = () => document.querySelector('button')!
const tap = () => act(async () => button().click())

beforeEach(async () => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  client = new QueryClient()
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
  ['refuses the second tap of a double tap', 10, 1],
  ['sends a tap made elsewhere', 200, 2],
])('%s between a result showing and the controls being disabled', async (_, clientX, predicted) => {
  device.predictedBattle.mockResolvedValue({ workspace: {}, viewerId: 'alice', screen: screen(5) })
  await tap()
  const click = new MouseEvent('click', { bubbles: true, clientX })
  Object.defineProperty(click, 'timeStamp', { value: performance.now() + 1 })
  await act(async () => void document.querySelector('[data-enabled]')!.dispatchEvent(click))
  expect(device.predictedBattle).toHaveBeenCalledTimes(predicted)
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

describe('presses the service settles while the first one’s result still waits for the rules', () => {
  const at = (outcome: string, seq: number) => ({
    result: { outcome, seq, reason: 'No.' },
    screen: { kind: 'battle', view: { seq, status: 'playing' } },
  })
  it.each([
    ['both land', [at('appended', 5), at('appended', 6)], 6],
    ['the first lands and the second is refused', [at('appended', 5), at('refused', 5)], 5],
    ['the first is stale, which drops the second', [at('stale', 5)], 5],
  ])('shows neither again on top of the answers when %s', async (_, answers, shown) => {
    let ready!: () => void
    device.savedBattleAt.mockReturnValue(new Promise((resolve) => (ready = () => resolve({ workspace: {}, viewerId: 'alice' }))))
    device.saveWaitingPress.mockReturnValue({ operationId: 'behind', saving: Promise.resolve() })
    device.forgetWaitingPress.mockResolvedValue(undefined)
    device.predictedBattle.mockResolvedValue({ workspace: {}, viewerId: 'alice', screen: { kind: 'battle', view: { seq: shown + 1 } } })
    service.submit.mockReset()
    for (const answer of answers) service.submit.mockResolvedValueOnce(answer)
    const score = document.querySelector<HTMLButtonElement>('[data-score]')!
    await act(async () => {
      score.click()
      score.click()
    })
    await act(async () => vi.advanceTimersByTimeAsync(100))
    device.savedBattleAt.mockResolvedValue({ workspace: {}, viewerId: 'alice' })
    await act(async () => ready())
    await act(async () => vi.advanceTimersByTimeAsync(100))
    expect(client.getQueryData<{ view: { seq: number } }>(['battle', 'token'])?.view.seq).toBe(shown)
    expect(service.submit).toHaveBeenCalledTimes(answers.length)
  })
})
