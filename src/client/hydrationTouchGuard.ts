/**
 * A touch on server-rendered content that React has not hydrated yet makes React hydrate all of it at once, in the
 * touch's own task, so on a phone a long roster holds the first swipe for half a second and then jumps to the finger.
 * Until an area marked `data-touch-guard` has committed, its touches skip React and the browser just scrolls; React
 * goes on hydrating in the background. Clicks are left alone, so a tap still reaches React and acts as before.
 *
 * A long press needs React to see its start: Base UI's context menu trigger times the hold from `touchstart`, and it
 * hides the native callout on iOS, so the browser's own `contextmenu` is no fallback. So a lone finger that stays put
 * for `HOLD_MS` is handed back: its saved `pointerdown` and `touchstart` are dispatched again, React hydrates in that
 * task if it still has to, and the rest of that finger reaches React, start and end alike, as on a committed list.
 * A held finger is not scrolling, so the stall there costs nothing, and the menu opens `HOLD_MS` later than usual.
 * A finger that moves before then stays hidden to its end.
 */
const GUARDED = '[data-touch-guard]'
const committed = new WeakSet<Element>()

/** A ref for the guarded area: once React has committed it, touches on it reach React again. */
export const touchGuardCommitted = (element: Element | null) => {
  if (element) committed.add(element)
}

/** Shorter than a long press, longer than a swipe takes to leave the slop. */
const HOLD_MS = 250
/** Base UI's own long-press tolerance: a finger that drifts further would cancel the menu anyway. */
const HOLD_SLOP = 10

const options = { capture: true, passive: true } as const

/** Listens on the window, ahead of React's listeners on the document, so a stopped touch never reaches React. */
export function guardTouchesUntilHydrated(target: Window) {
  // Each pointer and touch that started on an unhydrated area stays hidden from React to its end, so React never sees
  // half of it: an end without its start is a discrete event on unhydrated content and would hydrate synchronously.
  const pointers = new Set<number>()
  const touches = new Set<number>()
  type Saved<E extends Event> = { event: E; target: EventTarget }
  // Pointer events come first, so the lone guarded pointer when a lone guarded touch starts is the same finger.
  let lastDown: Saved<PointerEvent> | null = null
  type Hold = { start: Saved<TouchEvent>; down: Saved<PointerEvent> | null; id: number; x: number; y: number; timer: number }
  let hold: Hold | null = null
  let replaying: Event | null = null
  const unhydrated = (event: Event) => {
    const area = event.target instanceof Element ? event.target.closest(GUARDED) : null
    return area !== null && !committed.has(area)
  }
  const cancelHold = () => {
    if (hold) target.clearTimeout(hold.timer)
    hold = null
  }
  // A finished dispatch clears its stop flags, so the same event can go round again, this time past the guard.
  const replay = ({ event, target: origin }: Saved<Event>) => {
    replaying = event
    try {
      origin.dispatchEvent(event)
    } finally {
      replaying = null
    }
  }
  const release = () => {
    if (!hold) return
    const { start, down, id } = hold
    hold = null
    touches.delete(id)
    if (down && pointers.delete(down.event.pointerId)) replay(down)
    replay(start)
  }

  target.addEventListener(
    'pointerdown',
    (event) => {
      if (event === replaying || event.pointerType !== 'touch' || !unhydrated(event) || event.target === null) return
      pointers.add(event.pointerId)
      lastDown = { event, target: event.target }
      event.stopImmediatePropagation()
    },
    options,
  )
  const pointerEnd = (event: PointerEvent) => {
    if (pointers.delete(event.pointerId)) event.stopImmediatePropagation()
  }
  target.addEventListener('pointerup', pointerEnd, options)
  target.addEventListener('pointercancel', pointerEnd, options)

  target.addEventListener(
    'touchstart',
    (event) => {
      if (event === replaying) return
      // A second finger makes it a pinch or a two-finger swipe, never a long press.
      cancelHold()
      if (!unhydrated(event) || event.target === null) return
      for (const touch of Array.from(event.changedTouches)) touches.add(touch.identifier)
      event.stopImmediatePropagation()
      const [touch] = event.changedTouches
      if (event.touches.length !== 1 || !touch) return
      const down = pointers.size === 1 && lastDown && pointers.has(lastDown.event.pointerId) ? lastDown : null
      hold = {
        start: { event, target: event.target },
        down,
        id: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        timer: target.setTimeout(release, HOLD_MS),
      }
    },
    options,
  )
  target.addEventListener(
    'touchmove',
    (event) => {
      if (!hold) return
      const { id, x, y } = hold
      const touch = Array.from(event.changedTouches).find((each) => each.identifier === id)
      if (touch && Math.max(Math.abs(touch.clientX - x), Math.abs(touch.clientY - y)) > HOLD_SLOP) cancelHold()
    },
    options,
  )
  const touchEnd = (event: TouchEvent) => {
    let guarded = false
    for (const touch of Array.from(event.changedTouches)) {
      if (hold?.id === touch.identifier) cancelHold()
      if (touches.delete(touch.identifier)) guarded = true
    }
    if (guarded) event.stopImmediatePropagation()
  }
  target.addEventListener('touchend', touchEnd, options)
  target.addEventListener('touchcancel', touchEnd, options)
}
