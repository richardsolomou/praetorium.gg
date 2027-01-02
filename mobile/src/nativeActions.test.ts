import demo from '../../mobile/watch/demo-battle.json'
import { describe, expect, it, vi } from 'vitest'
import { emptyLocalState } from '../../src/contracts/localState'
import { NATIVE_EVENTS } from '../../src/contracts/nativeBridge'
import {
  NATIVE_BRIDGE_SCRIPT,
  nativeAnswerScript,
  nativeCapabilityScript,
  nativeUpdateScript,
  parseNativeActionRequest,
} from './nativeActions'

describe('parseNativeActionRequest', () => {
  it('accepts an account snapshot and its explicit removal', () => {
    const snapshot = { version: 1, owner: 'alice', queries: [{ key: ['me'], data: { id: 'alice' }, updatedAt: 1 }] }
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-app-snapshot', id: 'save-1', snapshot }))).toEqual({
      kind: 'app-snapshot',
      id: 'save-1',
      snapshot,
    })
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-app-snapshot', id: 'clear-1', snapshot: null }))).toEqual({
      kind: 'app-snapshot',
      id: 'clear-1',
      snapshot: null,
    })
  })

  it('accepts a menu whose submenu holds another', () => {
    const attach = { label: 'Attach', sections: [{ rows: [{ id: 0, label: 'Captain' }] }] }
    const menu = {
      anchor: { x: 1, y: 2, width: 3, height: 4 },
      sections: [{ rows: [{ label: 'Intercessors', sections: [{ rows: [attach] }] }] }],
    }
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-menu', id: 'menu-1', menu }))).toEqual({
      kind: 'menu',
      id: 'menu-1',
      menu,
    })
  })

  it('answers a save briefly only when the page asks and none of its work was dropped', () => {
    const state = { ...emptyLocalState('alice'), documents: { one: { data: {}, serverVersion: 1 } } }
    const brief = (message: Record<string, unknown>) => {
      const request = { version: 3, type: 'native-local-state', id: 'save-1', owner: 'alice', epoch: 'epoch', expectedRevision: 0 }
      const action = parseNativeActionRequest(JSON.stringify({ ...request, ...message }))
      return action?.kind === 'local-state' ? action.brief : null
    }
    expect(brief({ state, brief: true })).toBe(true)
    expect(brief({ state })).toBe(false)
    expect(brief({ state: null, brief: true })).toBe(false)
    expect(brief({ state: { ...state, addedLater: [] }, brief: true })).toBe(false)
    const outdated = { ...state.documents, 'sealed-event:old': { data: {}, serverVersion: 1 } }
    expect(brief({ state: { ...state, documents: outdated }, brief: true })).toBe(false)
  })

  it('rejects mismatched owners and private data without an owner', () => {
    for (const snapshot of [
      { version: 1, owner: 'bob', queries: [{ key: ['me'], data: { id: 'alice' }, updatedAt: 1 }] },
      { version: 1, owner: null, queries: [{ key: ['home-rosters'], data: ['Alice army'], updatedAt: 1 }] },
    ])
      expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-app-snapshot', id: 'save-1', snapshot }))).toBeNull()
  })

  it('accepts an internal share link', () => {
    expect(
      parseNativeActionRequest(
        JSON.stringify({ version: 3, type: 'native-share', url: 'https://praetorium.gg/battles/abc?seat=two#turn' }),
      ),
    ).toEqual({ kind: 'share', url: 'https://praetorium.gg/battles/abc?seat=two#turn' })
  })

  it('rejects an external share link', () => {
    expect(
      parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-share', url: 'https://example.com/battles/abc' })),
    ).toBeNull()
  })

  it('accepts battle, haptic, and print actions', () => {
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-battle-active', active: true }))).toEqual({
      kind: 'battle-active',
      active: true,
    })
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-haptic' }))).toEqual({ kind: 'haptic', haptic: 'success' })
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-haptic', haptic: 'selection' }))).toEqual({
      kind: 'haptic',
      haptic: 'selection',
    })
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-haptic', haptic: 'rumble' }))).toBeNull()
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-back-gesture', enabled: true }))).toEqual({
      kind: 'back-gesture',
      enabled: true,
    })
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-back-gesture' }))).toBeNull()
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-screen-cover', covered: false }))).toEqual({
      kind: 'screen-cover',
      covered: false,
    })
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-print', html: '<html></html>' }))).toEqual({
      kind: 'print',
      html: '<html></html>',
    })
  })

  it('accepts supported new-window links and rejects unsafe ones', () => {
    expect(
      parseNativeActionRequest(
        JSON.stringify({ version: 3, type: 'native-open-window', url: 'https://praetorium.gg/factions/necrons/datasheets/warriors' }),
      ),
    ).toEqual({ kind: 'open-window', url: 'https://praetorium.gg/factions/necrons/datasheets/warriors' })
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-open-window', url: 'https://example.com/rules' }))).toEqual({
      kind: 'open-window',
      url: 'https://example.com/rules',
    })
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-open-window', url: 'javascript:alert(1)' }))).toBeNull()
  })

  it('rejects unknown bridge versions and oversized print documents', () => {
    expect(parseNativeActionRequest(JSON.stringify({ version: 2, type: 'native-haptic' }))).toBeNull()
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-print', html: 'x'.repeat(2_000_001) }))).toBeNull()
  })

  it('accepts a push request naming its reply', () => {
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-push', id: 'request-1', prompt: true }))).toEqual({
      kind: 'push',
      id: 'request-1',
      prompt: true,
    })
  })

  it.each([{ id: 'x', prompt: 'yes' }, { id: "'); alert(1); ('", prompt: false }, { prompt: false }])(
    'rejects a push request %j',
    (request) => {
      expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-push', ...request }))).toBeNull()
    },
  )

  it('accepts the read notices and unread count for the badge', () => {
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-notices', readIds: ['7'], unread: 2 }))).toEqual({
      kind: 'notices',
      readIds: ['7'],
      unread: 2,
    })
  })

  it.each([{ readIds: ['abc'], unread: 0 }, { readIds: [], unread: -1 }, { readIds: '7', unread: 0 }, { readIds: [] }])(
    'rejects a notices update %j',
    (update) => {
      expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-notices', ...update }))).toBeNull()
    },
  )
})

describe('nativeAnswerScript', () => {
  it('dispatches the answer to the page as data rather than code', () => {
    const dispatched: unknown[] = []
    const script = nativeAnswerScript(NATIVE_EVENTS.push, {
      id: 'request-1',
      status: 'granted',
      token: 'ExponentPushToken["x"]',
      platform: 'ios',
    })
    // oxlint-disable-next-line typescript/no-implied-eval -- Execute the injected script the way the WebView does.
    const run = new Function('window', 'CustomEvent', script)
    run(
      { dispatchEvent: (event: { detail: unknown }) => dispatched.push(event.detail) },
      class {
        detail: unknown
        constructor(_name: string, init: { detail: unknown }) {
          this.detail = init.detail
        }
      },
    )

    expect(dispatched).toEqual([{ id: 'request-1', status: 'granted', token: 'ExponentPushToken["x"]', platform: 'ios' }])
  })
})

describe('NATIVE_BRIDGE_SCRIPT', () => {
  it('waits for the document root when the WebView injects the bridge first', () => {
    let mutationCallback: (() => void) | undefined
    const disconnect = vi.fn()
    class TestMutationObserver {
      constructor(callback: () => void) {
        mutationCallback = callback
      }
      observe() {}
      disconnect() {
        disconnect()
      }
    }
    const window = { open: vi.fn(), ReactNativeWebView: { postMessage: vi.fn() } }
    const document = {
      baseURI: 'https://praetorium.gg/',
      documentElement: null as { dataset: Record<string, string> } | null,
      addEventListener: vi.fn(),
      querySelector: vi.fn(() => null),
    }
    class TestElement {
      closest() {
        return null
      }
    }
    // oxlint-disable-next-line typescript/no-implied-eval -- Execute the fixed injected script before the WebView creates its document root.
    const executeBridge = new Function('window', 'document', 'Element', 'URL', 'MutationObserver', NATIVE_BRIDGE_SCRIPT)
    executeBridge(window, document, TestElement, URL, TestMutationObserver)
    document.documentElement = { dataset: {} }
    mutationCallback!()
    expect(document.documentElement.dataset.nativeApp).toBe('true')
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('routes blank-target links and window.open through the native shell', () => {
    const messages: string[] = []
    const listeners = new Map<string, (event: Record<string, unknown>) => void>()
    const browserOpen = vi.fn()
    const anchor = { href: 'https://praetorium.gg/factions/necrons/datasheets/warriors', target: '_blank' }
    class TestElement {
      closest(selector: string) {
        return selector === 'a[target]' ? anchor : null
      }
    }
    const window = {
      open: browserOpen,
      ReactNativeWebView: { postMessage: (message: string) => messages.push(message) },
    }
    const document = {
      baseURI: 'https://praetorium.gg/rosters/abc',
      documentElement: { dataset: {} as Record<string, string> },
      addEventListener: (type: string, listener: (event: Record<string, unknown>) => void) => listeners.set(type, listener),
      querySelector: () => null,
    }
    // oxlint-disable-next-line typescript/no-implied-eval -- Execute the fixed injected script against a small WebView-shaped test harness.
    const executeBridge = new Function('window', 'document', 'Element', 'URL', NATIVE_BRIDGE_SCRIPT)
    executeBridge(window, document, TestElement, URL)
    expect(document.documentElement.dataset.nativeApp).toBe('true')

    const nativeOpen = window.open as unknown as (url: string, target?: string) => null
    expect(nativeOpen('/rosters/abc?print=true', '_blank')).toBeNull()
    expect(JSON.parse(messages[0]!)).toEqual({
      version: 3,
      type: 'native-open-window',
      url: 'https://praetorium.gg/rosters/abc?print=true',
    })
    expect(browserOpen).not.toHaveBeenCalled()

    const click = {
      defaultPrevented: false,
      button: 0,
      target: new TestElement(),
      preventDefault: vi.fn(),
      stopImmediatePropagation: vi.fn(),
    }
    listeners.get('click')!(click)
    expect(JSON.parse(messages[1]!)).toEqual({ version: 3, type: 'native-open-window', url: anchor.href })
    expect(click.preventDefault).toHaveBeenCalledOnce()
    expect(click.stopImmediatePropagation).toHaveBeenCalledOnce()
  })
})

it('names the running update to the page and keeps it as capabilities change', () => {
  const update = { app_update: '01a2ae11-4191-761d-a6a9-e6028daf57d2', app_update_at: '2026-12-25T16:38:00.000Z' }
  const shown = (running: typeof update | null) => {
    const window = { PraetoriumNative: { bridgeVersion: 3, capabilities: ['share'] }, dispatchEvent: vi.fn() }
    // oxlint-disable-next-line typescript/no-implied-eval -- Execute the fixed bridge scripts as the WebView does.
    new Function('window', `${nativeUpdateScript(running)}\n${nativeCapabilityScript('watch-battle', true)}`)(window)
    return window.PraetoriumNative
  }
  expect(shown(update)).toEqual({ bridgeVersion: 3, capabilities: ['share', 'watch-battle'], update })
  expect(shown(null)).toEqual({ bridgeVersion: 3, capabilities: ['share', 'watch-battle'] })
})

describe('watch bridge', () => {
  it('updates watch availability without duplicating or removing other capabilities', () => {
    const events: unknown[] = []
    const window = {
      PraetoriumNative: { bridgeVersion: 3, capabilities: ['share', 'watch-battle'] },
      dispatchEvent: (event: unknown) => events.push(event),
    }
    for (const enabled of [true, false]) {
      // oxlint-disable-next-line typescript/no-implied-eval -- Execute the fixed capability update as the WebView does.
      new Function('window', 'CustomEvent', nativeCapabilityScript('watch-battle', enabled))(
        window,
        class {
          constructor(readonly type: string) {}
        },
      )
    }
    expect({ capabilities: window.PraetoriumNative.capabilities, events }).toEqual({
      capabilities: ['share'],
      events: [{ type: 'praetorium-native-capabilities' }, { type: 'praetorium-native-capabilities' }],
    })
  })
  it('accepts a bounded live battle snapshot', () => {
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-watch-battle', snapshot: demo }))).toEqual({
      kind: 'watch-battle',
      snapshot: demo,
    })
  })

  it('clears the watch when leaving a live battle', () => {
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-watch-battle', snapshot: null }))).toEqual({
      kind: 'watch-battle',
      snapshot: null,
    })
  })
  it('rejects malformed watch snapshots', () => {
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-watch-battle', snapshot: { version: 1 } }))).toBeNull()
  })
  it('rejects a home widget line that leads off the application', () => {
    const item = { kind: 'battle', title: 'Game', detail: 'Round 1', path: 'https://example.com', due: null, urgent: false }
    const widget = { version: 1, updatedAt: 0, items: [item] }
    expect(parseNativeActionRequest(JSON.stringify({ version: 3, type: 'native-home-widget', widget }))).toBeNull()
  })
})
