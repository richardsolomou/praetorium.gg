import { withoutRecoveryKeys } from '../../routeErrors'

// PROTOTYPE (tmp/tab-switch-10x): a frozen copy of a tab's last screen, shown the moment the tab is tapped again and
// replaced by the live screen once that has drawn. Not production code.
//
// The copy holds only what was on screen: elements above the viewport keep their box as an empty stand-in, so what
// follows stays where it was, and elements below it are dropped. A screen of hundreds of rows copies a few dozen.

type Frozen = {
  href: string
  scrollY: number
  header: Element | null
  content: Element
  top: number
  left: number
  width: number
  minHeight: number
  background: string
  scrolls: { id: string; top: number; left: number }[]
  viewport: string
  takenAt: number
  nodes: number
}

const screens = new Map<string, Frozen>()
let shown: { overlay: HTMLElement; done: boolean; tap?: { x: number; y: number; text: string } } | null = null

const SKIPPED = new Set(['SCRIPT', 'IFRAME', 'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'TEMPLATE', 'NOSCRIPT', 'CANVAS'])
const SCROLLERS =
  '[data-slot="scroll-area-viewport"], [data-slot="roster-units"], [class*="overflow-x-auto"], [class*="overflow-y-auto"], [class*="overflow-auto"], [class*="overflow-x-scroll"]'
const MAX_AGE_MS = 5 * 60_000
/** Screens kept at once, the least recently left dropped first. */
const KEPT = 12

const viewportKey = () => `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}:${document.documentElement.className}`

let copied = 0

/** Strips what must not exist twice in one document: ids, radio groups, autofocus. */
function scrub(element: Element) {
  if (element.id) element.removeAttribute('id')
  if (element.hasAttribute('name')) element.removeAttribute('name')
  if (element.hasAttribute('autofocus')) element.removeAttribute('autofocus')
  if (element.hasAttribute('for')) element.removeAttribute('for')
}

function deepCopy(element: Element) {
  const copy = element.cloneNode(true) as Element
  scrub(copy)
  const inner = copy.querySelectorAll('[id], [name], [autofocus], [for], script, iframe, video, audio, object, embed, canvas')
  for (const node of inner) {
    if (SKIPPED.has(node.tagName)) node.remove()
    else scrub(node)
  }
  copied += copy.getElementsByTagName('*').length + 1
  return copy
}

/** Copies an element, keeping only the descendants that reach into [top, bottom). */
function copyVisible(element: Element, top: number, bottom: number): Element {
  const copy = element.cloneNode(false) as Element
  scrub(copy)
  copied++
  for (let child = element.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === Node.TEXT_NODE) {
      copy.appendChild(child.cloneNode(false))
      continue
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue
    const node = child as Element
    if (SKIPPED.has(node.tagName)) continue
    const rect = node.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) {
      // Hidden or empty: only its box matters, and it has none.
      const empty = node.cloneNode(false) as Element
      scrub(empty)
      copy.appendChild(empty)
      continue
    }
    if (rect.top >= bottom) continue
    if (rect.bottom <= top) {
      // Above the screen: an empty box of the same size keeps what follows in place.
      const stand = node.cloneNode(false) as HTMLElement
      scrub(stand)
      if (stand.style) {
        stand.style.setProperty('height', `${rect.height}px`, 'important')
        stand.style.setProperty('min-height', '0', 'important')
        stand.style.setProperty('max-height', 'none', 'important')
        stand.style.setProperty('width', `${rect.width}px`, 'important')
        stand.style.setProperty('padding', '0', 'important')
        stand.style.setProperty('border-width', '0', 'important')
        stand.style.setProperty('overflow', 'hidden', 'important')
      }
      copy.appendChild(stand)
      continue
    }
    copy.appendChild(rect.top >= top && rect.bottom <= bottom ? deepCopy(node) : copyVisible(node, top, bottom))
  }
  return copy
}

/** Keeps the screen being left, as it is drawn now, under its address. Returns the milliseconds it took. */
export function captureScreen(href: string) {
  const started = performance.now()
  const content = document.querySelector('[data-native-app-content]')
  if (!content) return 0
  const rect = content.getBoundingClientRect()
  const scrolled: { id: string; top: number; left: number }[] = []
  content.querySelectorAll<HTMLElement>(SCROLLERS).forEach((element, index) => {
    if (!element.scrollTop && !element.scrollLeft) return
    const id = String(index)
    element.setAttribute('data-frozen-scroll', id)
    scrolled.push({ id, top: element.scrollTop, left: element.scrollLeft })
  })
  copied = 0
  const header = document.querySelector('[data-mobile-app-header]')
  const headerRect = header?.getBoundingClientRect()
  const copy = copyVisible(content, 0, window.innerHeight)
  copy.removeAttribute('data-native-app-content')
  for (const { id } of scrolled) content.querySelector(`[data-frozen-scroll="${id}"]`)?.removeAttribute('data-frozen-scroll')
  screens.delete(href)
  screens.set(href, {
    href,
    scrollY: window.scrollY,
    header: header && headerRect && headerRect.height > 0 ? deepCopy(header) : null,
    content: copy,
    top: rect.top,
    left: rect.left,
    width: rect.width,
    minHeight: Math.max(0, window.innerHeight - rect.top),
    background: getComputedStyle(document.body).backgroundColor,
    scrolls: scrolled,
    viewport: viewportKey(),
    takenAt: Date.now(),
    nodes: copied,
  })
  for (const key of screens.keys()) if (screens.size > KEPT) screens.delete(key)
  const took = performance.now() - started
  performance.mark(`tab-lab:capture:${href.replaceAll(':', '')}:${Math.round(took * 10) / 10}:${copied}`)
  return took
}

export function forgetScreens(reason: string) {
  if (screens.size) performance.mark(`tab-lab:forget:${reason}`)
  screens.clear()
}

export function frozenScreenFor(href: string) {
  const screen = screens.get(href)
  if (!screen) return null
  if (screen.viewport !== viewportKey() || Date.now() - screen.takenAt > MAX_AGE_MS) {
    screens.delete(href)
    return null
  }
  return screen
}

/** Puts a tab's frozen screen over the page, in this task, so the next frame shows it. */
export function showScreen(href: string, options: { atTop?: boolean } = {}) {
  releaseScreen('superseded')
  const screen = frozenScreenFor(href)
  // A link opens its page at the top, so only a copy left at the top can stand in for it.
  if (!screen || (options.atTop && screen.scrollY > 4)) return false
  screens.delete(href)
  const overlay = document.createElement('div')
  overlay.setAttribute('data-frozen-screen', '')
  overlay.setAttribute('aria-hidden', 'true')
  overlay.style.cssText = `position:fixed;inset:0;z-index:45;overflow:hidden;contain:strict;touch-action:none;background:${screen.background}`
  if (screen.header) overlay.appendChild(screen.header)
  const content = screen.content as HTMLElement
  content.setAttribute('inert', '')
  content.style.position = 'absolute'
  content.style.top = `${screen.top}px`
  content.style.left = `${screen.left}px`
  content.style.width = `${screen.width}px`
  content.style.minHeight = `${screen.minHeight}px`
  content.style.margin = '0'
  overlay.appendChild(content)
  const state: NonNullable<typeof shown> = { overlay, done: false }
  // A tap on the frozen screen is held and given to the live screen once it takes over, if the same thing is there.
  const hold = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
    if (event.type !== 'pointerup' && event.type !== 'click') return
    const { clientX: x, clientY: y } = event as MouseEvent
    // Hit testing passes over inert content, so the control under the finger is found by its box.
    const target = [...overlay.querySelectorAll('a, button')].reverse().find((element) => {
      const rect = element.getBoundingClientRect()
      return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
    })
    state.tap = { x, y, text: target?.textContent?.trim() ?? '' }
  }
  for (const type of ['click', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'touchmove', 'wheel'])
    overlay.addEventListener(type, hold, { passive: false, capture: true })
  // After the live page's own scroll elements, so lookups by selector still find those first.
  document.body.appendChild(overlay)
  for (const { id, top, left } of screen.scrolls) {
    const element = content.querySelector<HTMLElement>(`[data-frozen-scroll="${id}"]`)
    if (element) {
      element.scrollTop = top
      element.scrollLeft = left
    }
  }
  shown = state
  performance.mark(`tab-lab:frozen-nodes:${screen.nodes}`)
  return true
}

/** Takes the frozen screen away, handing a held tap to the live screen if the same control is under it. */
export function releaseScreen(reason: string) {
  const current = shown
  if (!current || current.done) return
  current.done = true
  shown = null
  current.overlay.remove()
  performance.mark(`tab-lab:released:${reason}`)
  const tap = current.tap
  if (!tap || !tap.text) return
  const live = document.elementFromPoint(tap.x, tap.y)?.closest<HTMLElement>('a, button')
  if (live && live.textContent?.trim() === tap.text) live.click()
}

export function frozenScreenShown() {
  return Boolean(shown && !shown.done)
}

type LabRouter = {
  subscribe(event: 'onRendered', handler: (event: { toLocation: { pathname: string } }) => void): () => void
  navigate(options: { href: string; viewTransition?: boolean }): Promise<void>
  history: { location: { href: string }; subscribe(handler: () => void): () => void }
  state: { resolvedLocation?: { href: string }; location: { href: string } }
}

const pathOf = (href: string) => href.split(/[?#]/, 1)[0]!.replace(/\/$/, '') || '/'

/** Takes the frozen screen away two paints after the live screen for `href` has rendered, or after a watchdog. */
export function releaseOnRender(router: LabRouter, href: string) {
  const target = pathOf(href)
  const watchdog = window.setTimeout(() => {
    stop()
    releaseScreen('watchdog')
  }, 2_500)
  const stop = router.subscribe('onRendered', ({ toLocation }) => {
    if (pathOf(toLocation.pathname) !== target) return
    stop()
    window.clearTimeout(watchdog)
    void paint().then(paint).then(() => releaseScreen('rendered'))
  })
}

const paint = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve)))

let replaying = false

// The router's history listens for popstate from the moment it is created, and React draws an update made in a
// popstate listener before the listener returns. Listeners on the window run in the order they were added, so this one
// is added when the module loads, ahead of the router, to show a copy before the router draws.
let onPopstate: ((event: PopStateEvent) => void) | null = null
if (typeof window !== 'undefined') window.addEventListener('popstate', (event) => onPopstate?.(event))

/**
 * Frozen screens for any page: every link tap keeps the page being left, and a link back to a page left at its top,
 * or Back to any kept page, shows its copy in the tap's frame and only then lets the router render it.
 */
export function installPageFreezing(router: LabRouter, sameTab: (href: string) => boolean, initial: () => string) {
  // The address on screen: the history's own location, which moves with each push before the browser's address does
  // (pushes are batched). The router's resolved location lags a navigation that drew with a view transition.
  const current = () => withoutRecoveryKeys(router.history.location.href || initial())
  // The router's popstate listener can run ahead of this one (Chromium ran it first in the lab), so keep the entry
  // before the latest one as well: that is the page being left when the history has already moved.
  let now = current()
  let before = now
  const stopHistory = router.history.subscribe(() => {
    const next = current()
    if (next === now) return
    before = now
    now = next
  })
  const click = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
    if (!link || link.closest('[data-native-app-chrome], [data-frozen-screen]') || (link.target && link.target !== '_self') || link.hasAttribute('download')) return
    const url = new URL(link.href)
    if (url.origin !== window.location.origin) return
    const href = url.pathname + url.search + url.hash
    if (!sameTab(href) || href === current()) return
    if (!frozenScreenShown()) captureScreen(current())
    if (!showScreen(href, { atTop: true })) return
    event.preventDefault()
    event.stopImmediatePropagation()
    markShownLink('frozen-link')
    void paint().then(() => {
      releaseOnRender(router, href)
      void router.navigate({ href, viewTransition: false })
    })
  }
  const popstate = (event: PopStateEvent) => {
    // A copy already up belongs to a tab tap that is going back through history to the tab's entry.
    if (replaying || frozenScreenShown()) return
    const href = withoutRecoveryKeys(window.location.pathname + window.location.search + window.location.hash)
    if (!frozenScreenFor(href)) return
    const handled = current() === href
    // The page on screen is still the one being left; the address has already moved.
    captureScreen(handled ? before : current())
    if (!showScreen(href)) return
    markShownLink('frozen-back')
    releaseOnRender(router, href)
    if (handled) return
    // Ahead of the router's own listener: hold the event until the copy has painted, then hand it on.
    event.stopImmediatePropagation()
    void paint().then(() => {
      replaying = true
      try {
        window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
      } finally {
        replaying = false
      }
    })
  }
  document.addEventListener('click', click, true)
  onPopstate = popstate
  return () => {
    stopHistory()
    document.removeEventListener('click', click, true)
    if (onPopstate === popstate) onPopstate = null
  }
}

function markShownLink(how: string) {
  performance.mark(`tab-lab:shown:${how}`)
  window.dispatchEvent(new CustomEvent('tab-lab-shown', { detail: how }))
}
