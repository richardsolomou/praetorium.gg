import type { AnyRouter, RouterHistory } from '@tanstack/react-router'
import { afterPaint } from '../../afterPaint'
import { backClosesDialog } from '../../dialogHistory'
import { tellNativeScreens } from '../../nativeBridge'

/**
 * The iOS shell draws the back swipe itself: it pictures each screen as the page leaves it, and keeps the picture of the
 * one swiped to over the page until the page has drawn it.
 */
export function reportScreens(history: RouterHistory, router: AnyRouter) {
  const indexNow = () => history.location.state.__TSR_index
  // Wraps both rather than listening to the history: the router loads a redirect itself only while its history has no
  // listeners, and the saved app waits on that load before it draws anything.
  const { push, replace } = history
  history.push = (...args) => {
    const { href, state } = history.location
    // Pushes can run ahead of drawing, such as the parents a tab pushes in one tap, and a screen not drawn has no picture.
    if (router.state.resolvedLocation?.state.__TSR_key === state.__TSR_key)
      tellNativeScreens({
        type: 'leaving',
        index: state.__TSR_index,
        // An entry added later for the same address shows the page, not the dialog over it.
        ...(backClosesDialog(state) ? {} : { address: new URL(href, window.location.origin).href }),
      })
    tellNativeScreens({ type: 'moved', index: state.__TSR_index + 1 })
    push(...args)
  }
  history.replace = (...args) => {
    tellNativeScreens({ type: 'moved', index: indexNow() })
    replace(...args)
  }
  window.addEventListener('popstate', ({ state }) => {
    const index = (state as { __TSR_index?: number } | null)?.__TSR_index
    if (index !== undefined) tellNativeScreens({ type: 'moved', index, back: true })
  })
  router.subscribe('onRendered', ({ toLocation }) => {
    const index = toLocation.state.__TSR_index
    void afterPaint().then(() => tellNativeScreens({ type: 'drawn', index }))
  })
  dropSwipedTouches()
}

/** What the page is following when the shell takes a touch for a back swipe is cancelled, and hears no more of it. */
function dropSwipedTouches() {
  let touched: EventTarget | null = null
  let swiping = false
  const capture = { capture: true, passive: true }
  window.addEventListener(
    'touchstart',
    ({ target }) => {
      touched = target
      swiping = false
    },
    capture,
  )
  for (const type of ['touchmove', 'touchend', 'touchcancel', 'pointermove', 'pointerup', 'pointercancel'])
    window.addEventListener(type, (event) => swiping && event.isTrusted && event.stopImmediatePropagation(), capture)
  window.addEventListener('praetorium:back-swipe', () => {
    swiping = true
    touched?.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' }))
    touched?.dispatchEvent(new TouchEvent('touchcancel', { bubbles: true }))
  })
}
