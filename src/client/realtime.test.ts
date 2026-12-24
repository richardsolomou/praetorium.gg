import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NATIVE_EVENTS } from '../contracts/nativeBridge'

const captured: string[] = []
vi.mock('posthog-js', () => ({ posthog: { capture: (event: string) => captured.push(event) } }))

// Sockets the real Centrifuge client opens; none ever answers, so each connection stays in its connecting state.
const sockets: string[] = []
class SilentSocket {
  binaryType = ''
  onopen: unknown = null
  onclose: unknown = null
  onerror: unknown = null
  onmessage: unknown = null
  constructor(url: string) {
    sockets.push(url)
  }
  send() {}
  close() {}
}

const tokens = vi.fn(async () => Response.json({ token: 'token' }))

beforeEach(() => {
  vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { host: 'praetorium.gg', protocol: 'https:' } }))
  vi.stubGlobal('WebSocket', SilentSocket)
  tokens.mockClear()
  vi.stubGlobal('fetch', tokens)
  sockets.length = 0
  captured.length = 0
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('realtime connection', () => {
  it('opens a fresh socket when the app returns to the foreground, without reporting an outage', async () => {
    const { holdRealtimeClient } = await import('./realtime')
    const held = holdRealtimeClient()
    await vi.waitFor(() => expect(sockets).toHaveLength(1))

    window.dispatchEvent(new Event(NATIVE_EVENTS.appResume))
    await vi.waitFor(() => expect(sockets).toHaveLength(2))
    expect(captured).toEqual([])

    held.release()
    window.dispatchEvent(new Event(NATIVE_EVENTS.appResume))
    // Long past Centrifuge's connect timeout and reconnect backoff, so any reconnect it scheduled would have opened.
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sockets).toHaveLength(2)
  })

  it('asks for a new token as the app returns only once the one it holds has run out', async () => {
    const { holdRealtimeClient } = await import('./realtime')
    const held = holdRealtimeClient()
    await vi.waitFor(() => expect(sockets).toHaveLength(1))
    const asked: number[] = []
    for (const away of [60_000, 5 * 60_000]) {
      vi.setSystemTime(Date.now() + away)
      window.dispatchEvent(new Event(NATIVE_EVENTS.appResume))
      await vi.waitFor(() => expect(sockets).toHaveLength(asked.length + 2))
      asked.push(tokens.mock.calls.length)
    }
    held.release()
    expect(asked).toEqual([1, 2])
  })
})
