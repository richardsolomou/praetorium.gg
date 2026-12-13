import type { AnyRouter, RouterHistory } from '@tanstack/react-router'
import { posthog } from 'posthog-js'
import { bundledPostHog } from '../../../contracts/posthog'
import { afterPaint } from '../../afterPaint'
import { compactChrome } from './useCompactChrome'

// A frozen screen is a copy of what a screen showed when the player left it, put up in the frame of the tap that
// returns to it while the router draws the real screen underneath, then taken away. Only the visible part is copied:
// elements above the viewport keep their box as an empty stand-in so what follows stays in place, and elements below it
// are dropped, so a screen of hundreds of rows copies a hundred or so nodes.

type Frozen = {
  header: Element | null
  content: HTMLElement
  top: number
  left: number
  width: number
  scrollY: number
  scrolls: { top: number; left: number }[]
  background: string
  viewport: string
  takenAt: number
}

type Shown = {
  overlay: HTMLElement
  rendered: boolean
  panned: boolean
  /** The page's scroll in the copy, and how far a pan on the copy has moved it since. */
  scrollY: number
  pannedBy: number
  touch?: { x: number; y: number }
  tap?: { x: number; y: number; control: string }
  /** Aborted when the copy goes, to end what watches it. */
  gone: AbortController
}

const screens = new Map<string, Frozen>()
let shown: Shown | null = null

const SKIPPED = new Set(['SCRIPT', 'IFRAME', 'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'TEMPLATE', 'NOSCRIPT', 'CANVAS'])
const SCROLLERS =
  '[data-slot="scroll-area-viewport"], [data-slot="roster-units"], [class*="overflow-x-auto"], [class*="overflow-y-auto"], [class*="overflow-auto"]'
const MAX_AGE_MS = 5 * 60_000
/** Screens kept at once, the least recently left dropped first. */
const KEPT = 12
/** How far a finger moves on the copy before it counts as a scroll rather than a tap. */
const PAN_PX = 10

/** On phones, wherever PostHog's `frozen-screens` flag is on, and always where PostHog isn't built in (development and browser tests). */
export function frozenScreensOn() {
  return compactChrome() && (!bundledPostHog || posthog.isFeatureEnabled('frozen-screens') === true)
}

// A copy drawn for another size or theme would show in the wrong place or colours.
const viewport = () => `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}:${document.documentElement.className}`

/** Strips what must not exist twice in one document. */
function scrub(element: Element) {
  for (const name of ['id', 'name', 'for', 'autofocus']) element.removeAttribute(name)
}

function deepCopy(element: Element) {
  const copy = element.cloneNode(true) as Element
  scrub(copy)
  for (const node of copy.querySelectorAll('[id], [name], [for], [autofocus], script, iframe, video, audio, object, embed, canvas'))
    if (SKIPPED.has(node.tagName)) node.remove()
    else scrub(node)
  return copy
}

/** Copies an element, keeping only the descendants that reach into the viewport. */
function copyVisible(element: Element, bottom: number): Element {
  const copy = element.cloneNode(false) as Element
  scrub(copy)
  for (let child = element.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === Node.TEXT_NODE) copy.appendChild(child.cloneNode(false))
    if (child.nodeType !== Node.ELEMENT_NODE || SKIPPED.has((child as Element).tagName)) continue
    const node = child as Element
    const rect = node.getBoundingClientRect()
    // No box: hidden, so only the element itself is kept, unless its children draw in its place.
    if (!rect.width && !rect.height) {
      const empty = getComputedStyle(node).display === 'contents' ? copyVisible(node, bottom) : node.cloneNode(false)
      scrub(empty as Element)
      copy.appendChild(empty)
      continue
    }
    if (rect.top >= bottom) continue
    if (rect.bottom <= 0) {
      // Above the viewport: an empty box of the same size keeps what follows in place.
      const stand = node.cloneNode(false) as HTMLElement
      scrub(stand)
      stand.style?.setProperty('width', `${rect.width}px`, 'important')
      stand.style?.setProperty('height', `${rect.height}px`, 'important')
      stand.style?.setProperty('min-height', '0', 'important')
      stand.style?.setProperty('padding', '0', 'important')
      stand.style?.setProperty('border-width', '0', 'important')
      stand.style?.setProperty('overflow', 'hidden', 'important')
      copy.appendChild(stand)
      continue
    }
    // A scroll area's box can sit inside the viewport while its rows run far past it, so it is copied row by row too.
    const whole = rect.top >= 0 && rect.bottom <= bottom && !node.matches(SCROLLERS) && !node.querySelector(SCROLLERS)
    copy.appendChild(whole ? deepCopy(node) : copyVisible(node, bottom))
  }
  return copy
}

/** Keeps the screen on display under its address, to show when the player comes back to it. */
export function freezeScreen(href: string) {
  const content = document.querySelector<HTMLElement>('[data-native-app-content]')
  if (!content || shown) return
  // Marked so the copy's matching scroll areas can be scrolled to the same place.
  const scrollers = [...content.querySelectorAll<HTMLElement>(SCROLLERS)].filter((element) => element.scrollTop || element.scrollLeft)
  scrollers.forEach((element, index) => element.setAttribute('data-frozen-scroll', String(index)))
  // The live page keeps the document's only h1; the copy's are drawn as they look, by a plain element.
  const headings = [...content.querySelectorAll('h1')].map((heading, index) => {
    heading.setAttribute('data-frozen-h1', String(index))
    return getComputedStyle(heading)
  })
  const copy = copyVisible(content, window.innerHeight) as HTMLElement
  for (const element of [...scrollers, ...content.querySelectorAll('[data-frozen-h1]')]) {
    element.removeAttribute('data-frozen-scroll')
    element.removeAttribute('data-frozen-h1')
  }
  for (const heading of copy.querySelectorAll<HTMLElement>('h1[data-frozen-h1]')) {
    const style = headings[Number(heading.dataset.frozenH1)]!
    const plain = document.createElement('div')
    for (const { name, value } of heading.attributes) plain.setAttribute(name, value)
    for (const property of ['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-transform', 'text-wrap'])
      plain.style.setProperty(property, style.getPropertyValue(property))
    plain.append(...heading.childNodes)
    heading.replaceWith(plain)
  }
  const header = document.querySelector('[data-mobile-app-header]')
  const rect = content.getBoundingClientRect()
  screens.delete(href)
  screens.set(href, {
    header: header && header.getBoundingClientRect().height > 0 ? deepCopy(header) : null,
    content: copy,
    top: rect.top,
    left: rect.left,
    width: rect.width,
    scrollY: window.scrollY,
    scrolls: scrollers.map((element) => ({ top: element.scrollTop, left: element.scrollLeft })),
    // The page's colour is on the root element; the body is see-through, which would let the page below show through.
    background: getComputedStyle(document.documentElement).backgroundColor,
    viewport: viewport(),
    takenAt: Date.now(),
  })
  for (const key of screens.keys()) if (screens.size > KEPT) screens.delete(key)
}

/** Drops the kept copies, not the one on screen, after anything that may change what a screen shows, such as a save. */
export function forgetFrozenScreens() {
  screens.clear()
}

/** Drops the kept copies and takes the one on screen away without replaying a tap made on it, as when another account signs in. */
export function forgetAllFrozenScreens() {
  forgetFrozenScreens()
  discardFrozenScreen()
}

/** Takes the copy on screen away without replaying a tap made on it, as when another tab is opened before it drew. */
export function discardFrozenScreen() {
  shown?.overlay.remove()
  shown?.gone.abort()
  shown = null
}

/** Whether a kept copy of `href` can still be shown, so a tap that can't use one copies nothing. */
export function frozenScreenKept(href: string, { atTop = false } = {}) {
  const screen = screens.get(href)
  return (
    screen !== undefined && screen.viewport === viewport() && Date.now() - screen.takenAt <= MAX_AGE_MS && !(atTop && screen.scrollY > 4)
  )
}

export function frozenScreenShown() {
  return Boolean(shown)
}

/** Whether the player has started scrolling on the copy on screen. */
export function frozenScreenPanned() {
  return Boolean(shown?.panned)
}

/** What a tapped control does: a link by where it goes, a button by its name. Empty for a control with neither. */
function controlOf(element: Element) {
  const name =
    element instanceof HTMLAnchorElement ? element.getAttribute('href') : element.getAttribute('aria-label') || element.textContent?.trim()
  return name ? `${element.tagName} ${name}` : ''
}

/**
 * Puts the copy of `href` over the page in this task, so the next frame shows it. A copy left scrolled down can't stand
 * in for a page that opens at its top. Returns the copy on screen, if one is up.
 */
export function showFrozenScreen(href: string, { atTop = false } = {}): Shown | null {
  discardFrozenScreen()
  const screen = screens.get(href)
  const usable = frozenScreenKept(href, { atTop })
  screens.delete(href)
  if (!screen || !usable) return null
  const overlay = document.createElement('div')
  overlay.setAttribute('data-frozen-screen', '')
  overlay.setAttribute('aria-hidden', 'true')
  // Under the tab bar (z-50), over the header and the page. `clip` rather than `hidden`, so the overlay is no scroll
  // container and a pan on it scrolls the page underneath.
  overlay.style.cssText = `position:fixed;inset:0;z-index:45;overflow:clip;background:${screen.background}`
  if (screen.header) {
    screen.header.setAttribute('inert', '')
    overlay.appendChild(screen.header)
  }
  const { content } = screen
  content.setAttribute('inert', '')
  content.style.cssText += `;position:absolute;top:${screen.top}px;left:${screen.left}px;width:${screen.width}px;margin:0`
  overlay.appendChild(content)
  const state: Shown = { overlay, rendered: false, panned: false, scrollY: screen.scrollY, pannedBy: 0, gone: new AbortController() }
  // Inert content can't be the target of a tap, so a tap lands on the overlay, and the control under it is found by its box.
  overlay.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    const target = [...overlay.querySelectorAll('a, button')].toReversed().find((element) => {
      const box = element.getBoundingClientRect()
      return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom
    })
    const control = target && controlOf(target)
    if (control) state.tap = { x: event.clientX, y: event.clientY, control }
  })
  // Passive, so the browser scrolls the page underneath without waiting for the router's render to finish. A scroll
  // takes the copy away once the real page is there, as the copy itself can't scroll.
  const pan = () => {
    state.panned = true
    if (state.rendered) releaseFrozenScreen()
  }
  overlay.addEventListener('touchstart', ({ touches }) => (state.touch = { x: touches[0]!.clientX, y: touches[0]!.clientY }), {
    passive: true,
  })
  overlay.addEventListener(
    'touchmove',
    ({ touches }) => {
      const { touch } = state
      if (!touch) return
      state.pannedBy = touch.y - touches[0]!.clientY
      const dx = Math.abs(touches[0]!.clientX - touch.x)
      const dy = Math.abs(state.pannedBy)
      if (!state.panned && dy > PAN_PX && dy > dx) pan()
    },
    { passive: true },
  )
  overlay.addEventListener(
    'wheel',
    ({ deltaY }) => {
      state.pannedBy += deltaY
      pan()
    },
    { passive: true },
  )
  document.body.appendChild(overlay)
  content.querySelectorAll<HTMLElement>('[data-frozen-scroll]').forEach((element) => {
    const scroll = screen.scrolls[Number(element.dataset.frozenScroll)]
    if (scroll) element.scrollTo(scroll.left, scroll.top)
  })
  shown = state
  return state
}

/**
 * Takes the copy away. A tap made on it is handed to the live control under the same point once the page is drawn, if
 * that control does the same: a link to the same address, or a header button of that name. Buttons in the page act on
 * what their row shows, which may have changed under the copy, so a tap on one is dropped.
 */
function releaseFrozenScreen() {
  const current = shown
  if (!current) return
  shown = null
  current.overlay.remove()
  current.gone.abort()
  const { tap } = current
  if (!tap || !current.rendered) return
  const live = document.elementFromPoint(tap.x, tap.y)?.closest<HTMLElement>('a, button')
  if (!live || controlOf(live) !== tap.control) return
  if (live instanceof HTMLAnchorElement || live.closest('[data-mobile-app-header]')) live.click()
}

const pathOf = (href: string) => href.split(/[?#]/, 1)[0]!.replace(/\/$/, '') || '/'

/**
 * Takes `state`'s copy away at once when a move through history, such as a back swipe, lands anywhere but `href`, as it
 * would otherwise cover that screen and take its taps until the watchdog. The tab's own move to `href` keeps it.
 */
export function discardOnHistoryMove(state: Shown, href: string) {
  const moved = () => {
    if (shown === state && pathOf(window.location.pathname) !== pathOf(href)) discardFrozenScreen()
  }
  window.addEventListener('popstate', moved, { signal: state.gone.signal })
}

/** Takes `state`'s copy away once the router has drawn `href` and the browser has painted it, or after a watchdog. */
export function releaseWhenRendered(router: AnyRouter, href: string, state: Shown) {
  const done = () => {
    stop()
    window.clearTimeout(watchdog)
    if (shown === state) releaseFrozenScreen()
  }
  const watchdog = window.setTimeout(done, 2_500)
  const stop = router.subscribe('onRendered', ({ toLocation }) => {
    // Taken away already, such as by a back swipe, so neither a tap nor a pan made on it carries over.
    if (shown !== state) return done()
    if (pathOf(toLocation.pathname) !== pathOf(href)) return
    state.rendered = true
    if (state.panned) {
      done()
      // A pan made before the page was drawn moved the page being left; the drawn page takes it up from the copy.
      return window.scrollTo(0, state.scrollY + state.pannedBy)
    }
    // The page takes the copy's place: the router restores no scroll, and on Back the browser restores it against the
    // page being left.
    window.scrollTo(0, state.scrollY)
    // The page's first frame, then the frame of any rows it adds after its first paint.
    void afterPaint().then(afterPaint).then(done)
  })
}

/**
 * Back, Forward and the back swipe show the copy of the screen they return to. Each push keeps the screen it leaves, and
 * a move through history reaches the router only after the copy has painted: the browser history hands it on through
 * its `notify` property, and the router draws within that call.
 */
export function freezeOnHistory(history: RouterHistory, router: AnyRouter) {
  // What is on screen: pushes can run ahead of drawing, such as the parents a tab pushes in one tap.
  const drawn = () => router.state.resolvedLocation?.href ?? router.state.location.href
  // Wraps `push` rather than listening to the history: the router loads a redirect itself only while its history has no
  // listeners, and the saved app waits on that load before it draws anything.
  const push = history.push
  history.push = (...args) => {
    // Under a copy, the page may be a parent drawn in passing.
    if (frozenScreensOn() && !frozenScreenShown()) freezeScreen(drawn())
    push(...args)
  }
  const notify = history.notify
  // The copy put up for the latest move through history, and a count of moves, so a newer move supersedes a held one.
  let held: Shown | null = null
  let moves = 0
  history.notify = (action) => {
    if (!['BACK', 'FORWARD', 'GO'].includes(action.type) || !frozenScreensOn()) return notify(action)
    const move = ++moves
    // A second Back before the first one's screen has drawn goes past that screen, so its copy can't wait for it.
    if (held && shown === held) discardFrozenScreen()
    held = null
    // A copy still up belongs to a tab tap going back to the tab's own entry.
    if (frozenScreenShown()) return notify(action)
    const href = window.location.pathname + window.location.search + window.location.hash
    // An entry under the same address, such as a pane over a roster (its hash), would get a copy of the screen it leaves.
    if (href.split('#')[0] === drawn().split('#')[0]) return notify(action)
    freezeScreen(drawn())
    const copy = showFrozenScreen(href)
    if (!copy) return notify(action)
    held = copy
    releaseWhenRendered(router, href, copy)
    // A newer move has already reached the router, which reads the browser's latest entry, not this move's.
    void afterPaint().then(() => {
      if (move === moves) notify(action)
    })
  }
}
