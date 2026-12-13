// PROTOTYPE (tmp/tab-switch-10x): a frozen copy of a tab's last screen, shown the moment the tab is tapped again and
// replaced by the live screen once that has drawn. Not production code.
//
// The copy holds only what was on screen: elements above the viewport keep their box as an empty stand-in, so what
// follows stays where it was, and elements below it are dropped. A screen of hundreds of rows copies a few dozen.

type Frozen = {
  href: string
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
  copied += inner.length + 1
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

/** Keeps the screen a tab is leaving, as it is drawn now. Returns the milliseconds it took. */
export function captureScreen(tab: string, href: string) {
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
  screens.set(tab, {
    href,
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
  const took = performance.now() - started
  performance.mark(`tab-lab:capture:${tab}:${Math.round(took * 10) / 10}:${copied}`)
  return took
}

export function forgetScreens(reason: string) {
  if (screens.size) performance.mark(`tab-lab:forget:${reason}`)
  screens.clear()
}

export function frozenScreenFor(tab: string, href: string) {
  const screen = screens.get(tab)
  if (!screen) return null
  if (screen.href !== href || screen.viewport !== viewportKey() || Date.now() - screen.takenAt > MAX_AGE_MS) {
    screens.delete(tab)
    return null
  }
  return screen
}

/** Puts a tab's frozen screen over the page, in this task, so the next frame shows it. */
export function showScreen(tab: string, href: string) {
  releaseScreen('superseded')
  const screen = frozenScreenFor(tab, href)
  if (!screen) return false
  screens.delete(tab)
  const overlay = document.createElement('div')
  overlay.setAttribute('data-frozen-screen', tab)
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
    if (event.type !== 'click') return
    const { clientX: x, clientY: y } = event as MouseEvent
    const target = document.elementsFromPoint(x, y).find((element) => overlay.contains(element) && element !== overlay)
    state.tap = { x, y, text: target?.closest('a, button')?.textContent?.trim() ?? '' }
  }
  for (const type of ['click', 'pointerdown', 'touchstart', 'touchmove', 'wheel'])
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
