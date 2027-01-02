import { parseSavedReference, type SavedReference } from './offlineReference'
import { classifyNavigation } from './navigation'
import { MAX_APP_SNAPSHOT_BYTES, parseAppSnapshot, type AppSnapshot } from '../../src/contracts/appSnapshot'
import { scriptJson } from '../../src/contracts/embeddedReference'
import { MAX_LOCAL_STATE_BYTES, parseLocalState, parseUnmeasuredState, type LocalState } from '../../src/contracts/localState'

import { HAPTICS, NATIVE_EVENTS, type AppUpdate, type Haptic, type NativeEvent } from '../../src/contracts/nativeBridge'
import { NOTICE_ID, NOTICES_PER_USER } from '../../src/core/notificationConfig'
import { MAX_WATCH_MESSAGE_BYTES, parseWatchBattle, type WatchBattle } from '../../src/contracts/watchBattle'
import { MAX_NATIVE_MENU_BYTES, parseNativeMenu, type NativeMenu } from '../../src/contracts/nativeMenu'
import { MAX_HOME_WIDGET_BYTES, parseHomeWidget, type HomeWidget } from '../../src/contracts/homeWidget'

/** The local state epoch has the same shape. */
const isRequestId = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,64}$/.test(value)
const MAX_SHARE_TITLE_LENGTH = 160
const MAX_SHARE_URL_LENGTH = 2_048
const MAX_OPEN_WINDOW_URL_LENGTH = 2_048
const MAX_PRINT_HTML_LENGTH = 2_000_000

export type NativeActionRequest =
  | { kind: 'export-work'; id: string; state: LocalState }
  | {
      kind: 'local-state'
      owner: string
      id: string
      state?: LocalState | null
      epoch?: string
      expectedRevision?: number
      /** The page takes a save's answer without the state it just sent. */
      brief?: boolean
    }
  | { kind: 'watch-battle'; snapshot: WatchBattle | null }
  | { kind: 'home-widget'; widget: HomeWidget | null }
  | { kind: 'app-snapshot'; id: string; snapshot: AppSnapshot | null }
  | { kind: 'offline-save'; id: string; reference: SavedReference }
  | { kind: 'back-gesture'; enabled: boolean }
  | { kind: 'screen-cover'; covered: boolean }
  | { kind: 'battle-active'; active: boolean }
  | { kind: 'haptic'; haptic: Haptic }
  | { kind: 'menu'; id: string; menu: NativeMenu }
  | { kind: 'open-window'; url: string }
  | { kind: 'print'; html: string }
  | { kind: 'push'; id: string; prompt: boolean }
  | { kind: 'notices'; readIds: string[]; unread: number }
  | { kind: 'share'; title?: string; url: string }

/** Only the full answer shows that a newer page's field or document was dropped. */
const keptWhole = (kept: LocalState, given: unknown) => {
  const { documents, ...fields } = given as Record<string, unknown>
  return (
    Object.keys(fields).length + 1 === Object.keys(kept).length &&
    Object.keys(documents as object).length === Object.keys(kept.documents).length
  )
}

export function nativeAnswerScript(event: NativeEvent, detail: unknown) {
  return `window.dispatchEvent(new CustomEvent('${event}', { detail: ${scriptJson(detail)} })); true;`
}

export function parseNativeActionRequest(message: string): NativeActionRequest | null {
  try {
    const value = JSON.parse(message) as Record<string, unknown>
    if (value.version !== 3) return null
    if (value.type === 'native-export-work' && isRequestId(value.id) && message.length <= MAX_LOCAL_STATE_BYTES + 2048) {
      const state = parseLocalState(value.state)
      return state ? { kind: 'export-work', id: value.id, state } : null
    }
    if (
      value.type === 'native-local-state' &&
      typeof value.owner === 'string' &&
      value.owner.length > 0 &&
      value.owner.length <= 128 &&
      isRequestId(value.id) &&
      message.length <= MAX_LOCAL_STATE_BYTES + 2048
    ) {
      if (!('state' in value)) return { kind: 'local-state', owner: value.owner, id: value.id }
      const state = value.state === null ? null : parseUnmeasuredState(value.state)
      if (
        (state?.owner === value.owner || value.state === null) &&
        isRequestId(value.epoch) &&
        Number.isSafeInteger(value.expectedRevision) &&
        Number(value.expectedRevision) >= 0
      )
        return {
          kind: 'local-state',
          owner: value.owner,
          id: value.id,
          state,
          epoch: value.epoch,
          expectedRevision: Number(value.expectedRevision),
          brief: value.brief === true && state !== null && keptWhole(state, value.state),
        }
      return null
    }
    if (value.type === 'native-watch-battle' && new TextEncoder().encode(message).length <= MAX_WATCH_MESSAGE_BYTES) {
      const snapshot = value.snapshot === null ? null : parseWatchBattle(value.snapshot)
      return value.snapshot === null || snapshot ? { kind: 'watch-battle', snapshot } : null
    }
    if (value.type === 'native-home-widget' && message.length <= MAX_HOME_WIDGET_BYTES) {
      const widget = value.widget === null ? null : parseHomeWidget(value.widget)
      return value.widget === null || widget ? { kind: 'home-widget', widget } : null
    }
    if (value.type === 'native-app-snapshot' && isRequestId(value.id) && message.length <= MAX_APP_SNAPSHOT_BYTES + 1024) {
      const snapshot = value.snapshot === null ? null : parseAppSnapshot(value.snapshot)
      return value.snapshot === null || snapshot ? { kind: 'app-snapshot', id: value.id, snapshot } : null
    }
    if (value.type === 'native-offline-save' && isRequestId(value.id)) {
      const reference = parseSavedReference({ html: value.html, savedAt: value.savedAt })
      return reference ? { kind: 'offline-save', id: value.id, reference } : null
    }
    if (value.type === 'native-back-gesture' && typeof value.enabled === 'boolean') {
      return { kind: 'back-gesture', enabled: value.enabled }
    }
    if (value.type === 'native-screen-cover' && typeof value.covered === 'boolean') {
      return { kind: 'screen-cover', covered: value.covered }
    }
    if (value.type === 'native-battle-active' && typeof value.active === 'boolean') {
      return { kind: 'battle-active', active: value.active }
    }
    // A page from before the feels sends none, and meant the confirmation it always played.
    if (value.type === 'native-haptic') {
      if (value.haptic === undefined) return { kind: 'haptic', haptic: 'success' }
      return HAPTICS.includes(value.haptic as Haptic) ? { kind: 'haptic', haptic: value.haptic as Haptic } : null
    }
    if (value.type === 'native-menu' && isRequestId(value.id) && message.length <= MAX_NATIVE_MENU_BYTES) {
      const menu = parseNativeMenu(value.menu)
      return menu ? { kind: 'menu', id: value.id, menu } : null
    }
    if (value.type === 'native-open-window' && typeof value.url === 'string' && value.url.length <= MAX_OPEN_WINDOW_URL_LENGTH) {
      const decision = classifyNavigation(value.url)
      return decision.kind === 'blocked' ? null : { kind: 'open-window', url: decision.url }
    }
    if (value.type === 'native-print' && typeof value.html === 'string' && value.html.length <= MAX_PRINT_HTML_LENGTH) {
      return { kind: 'print', html: value.html }
    }
    if (value.type === 'native-push' && isRequestId(value.id) && typeof value.prompt === 'boolean') {
      return { kind: 'push', id: value.id, prompt: value.prompt }
    }
    if (
      value.type === 'native-notices' &&
      Array.isArray(value.readIds) &&
      value.readIds.length <= NOTICES_PER_USER &&
      value.readIds.every((id) => typeof id === 'string' && NOTICE_ID.test(id)) &&
      Number.isSafeInteger(value.unread) &&
      Number(value.unread) >= 0 &&
      Number(value.unread) <= NOTICES_PER_USER
    ) {
      return { kind: 'notices', readIds: value.readIds as string[], unread: Number(value.unread) }
    }
    if (value.type === 'native-share' && typeof value.url === 'string' && value.url.length <= MAX_SHARE_URL_LENGTH) {
      const decision = classifyNavigation(value.url)
      if (decision.kind !== 'internal') return null
      if (value.title !== undefined && (typeof value.title !== 'string' || value.title.length > MAX_SHARE_TITLE_LENGTH)) return null
      return { kind: 'share', url: decision.url, ...(typeof value.title === 'string' ? { title: value.title } : {}) }
    }
    return null
  } catch {
    return null
  }
}

export const NATIVE_BRIDGE_SCRIPT = `(() => {
  const capabilities = ['app-snapshot', 'local-state', 'back-gesture', 'battle-active', 'github-auth', 'haptic', 'haptic-styles', 'notice-sync', 'notifications', 'offline-reference', 'share'];
  window.PraetoriumNative = Object.freeze({ bridgeVersion: 3, capabilities });
  const markNativeApp = () => {
    if (!document.documentElement) return false;
    document.documentElement.dataset.nativeApp = 'true';
    return true;
  };
  if (!markNativeApp()) {
    const observer = new MutationObserver(() => {
      if (!markNativeApp()) return;
      observer.disconnect();
    });
    observer.observe(document, { childList: true });
  }
  const requestOpenWindow = (value) => {
    try {
      const url = new URL(String(value), document.baseURI).href;
      window.ReactNativeWebView.postMessage(JSON.stringify({ version: 3, type: 'native-open-window', url }));
      return true;
    } catch {
      return false;
    }
  };
  const browserOpen = window.open.bind(window);
  window.open = (url, target, features) => {
    const name = target === undefined ? '_blank' : String(target).trim().toLowerCase();
    if (url !== undefined && name === '_blank' && requestOpenWindow(url)) return null;
    return browserOpen(url, target, features);
  };
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    const source = event.target;
    const anchor = source instanceof Element ? source.closest('a[target]') : null;
    if (!anchor || anchor.target.trim().toLowerCase() !== '_blank' || !requestOpenWindow(anchor.href)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  window.print = () => {
    const root = document.documentElement.cloneNode(true);
    root.querySelectorAll('script, iframe').forEach((element) => element.remove());
    const head = root.querySelector('head');
    if (head) {
      const base = document.createElement('base');
      base.href = document.baseURI;
      head.prepend(base);
    }
    window.ReactNativeWebView.postMessage(JSON.stringify({ version: 3, type: 'native-print', html: '<!DOCTYPE html>' + root.outerHTML }));
  };
})(); true;`

/** Runs after `NATIVE_BRIDGE_SCRIPT`. */
export function nativeUpdateScript(update: AppUpdate | null) {
  return update ? `window.PraetoriumNative = Object.freeze({ ...window.PraetoriumNative, update: ${scriptJson(update)} }); true;` : ''
}

export function nativeCapabilityScript(
  capability:
    | 'battle-activity'
    | 'home-widget'
    | 'native-menu'
    | 'screen-cover'
    | 'verified-auth'
    | 'verified-auth-unsupported'
    | 'watch-battle',
  enabled: boolean,
) {
  return `(() => {
    if (!window.PraetoriumNative) return;
    const capabilities = window.PraetoriumNative.capabilities.filter(value => value !== '${capability}');
    ${enabled ? `capabilities.push('${capability}');` : ''}
    window.PraetoriumNative = Object.freeze({ ...window.PraetoriumNative, capabilities });
    window.dispatchEvent(new CustomEvent('${NATIVE_EVENTS.capabilities}'));
  })(); true;`
}
