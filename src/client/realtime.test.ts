import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NATIVE_EVENTS } from '../contracts/nativeBridge'

const calls: string[] = []

vi.mock('posthog-js', () => ({ posthog: { capture: (event: string) => calls.push(`capture ${event}`) } }))
vi.mock('centrifuge', () => {
  const State = { Disconnected: 'disconnected', Connecting: 'connecting', Connected: 'connected' }
  class Centrifuge {
    state = State.Disconnected
    on() {
      return this
    }
    setToken() {}
    connect() {
      calls.push('connect')
      this.state = State.Connected
    }
    disconnect() {
      calls.push('disconnect')
      this.state = State.Disconnected
    }
  }
  return { Centrifuge, State, UnauthorizedError: class extends Error {} }
})

beforeEach(() => {
  vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { host: 'praetorium.gg', protocol: 'https:' } }))
  calls.length = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('realtime connection', () => {
  it('starts a fresh connection when the app returns to the foreground, and none once nothing holds it', async () => {
    const { holdRealtimeClient } = await import('./realtime')
    const held = holdRealtimeClient()
    calls.length = 0

    window.dispatchEvent(new Event(NATIVE_EVENTS.appResume))
    expect(calls).toEqual(['disconnect', 'connect'])

    held.release()
    calls.length = 0
    window.dispatchEvent(new Event(NATIVE_EVENTS.appResume))
    expect(calls).toEqual([])
  })
})
