/**
 * A touch on server-rendered content that React has not hydrated yet makes React hydrate all of it at once, in the
 * touch's own task, so on a phone a long roster holds the first swipe for half a second and then jumps to the finger.
 * Until an area marked `data-touch-guard` has committed, its touches skip React and the browser just scrolls; React
 * goes on hydrating in the background. Clicks and context menus are left alone, so a tap or a long press still
 * reaches React and acts as before.
 */
const GUARDED = '[data-touch-guard]'
const committed = new WeakSet<Element>()

/** A ref for the guarded area: once React has committed it, touches on it reach React again. */
export const touchGuardCommitted = (element: Element | null) => {
  if (element) committed.add(element)
}

const options = { capture: true, passive: true } as const

/** Listens on the window, ahead of React's listeners on the document, so a stopped touch never reaches React. */
export function guardTouchesUntilHydrated(target: Window) {
  // A gesture that started on an unhydrated area stays hidden from React to its end, so React never sees half of it.
  let pointer: number | null = null
  let touching = false
  const unhydrated = (event: Event) => {
    const area = event.target instanceof Element ? event.target.closest(GUARDED) : null
    return area !== null && !committed.has(area)
  }
  target.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType !== 'touch' || !unhydrated(event)) return
      pointer = event.pointerId
      event.stopImmediatePropagation()
    },
    options,
  )
  const pointerEnd = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return
    pointer = null
    event.stopImmediatePropagation()
  }
  target.addEventListener('pointerup', pointerEnd, options)
  target.addEventListener('pointercancel', pointerEnd, options)
  target.addEventListener(
    'touchstart',
    (event) => {
      if (!touching && pointer === null && !unhydrated(event)) return
      touching = true
      event.stopImmediatePropagation()
    },
    options,
  )
  const touchEnd = (event: TouchEvent) => {
    if (!touching) return
    if (event.touches.length === 0) touching = false
    event.stopImmediatePropagation()
  }
  target.addEventListener('touchend', touchEnd, options)
  target.addEventListener('touchcancel', touchEnd, options)
}
