/**
 * A touch on unhydrated content makes React hydrate all of it in the touch's own task, which stalls a long roster's
 * first swipe, so touches inside `data-touch-guard` skip React until it commits; a finger still for `HOLD_MS` is
 * replayed because Base UI's long press needs its `touchstart`.
 */
const GUARDED = '[data-touch-guard]'
const committed = new WeakSet<Element>()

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
  // Hidden to its end, since an end without its start is a discrete event that would hydrate synchronously.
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
