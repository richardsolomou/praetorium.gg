import { useEffect } from 'react'
import { requestNativeHaptic } from '../../nativeBridge'

/** Anything a finger presses: buttons, links, menu items, choices and disclosures. Labels are left out because their click reaches the control they label. */
const PRESSABLE = `:is(button, a[href], summary, select, input:is([type='button'], [type='submit'], [type='reset'], [type='checkbox'], [type='radio']), [role='button'], [role='link'], [role='menuitem'], [role='menuitemradio'], [role='menuitemcheckbox'], [role='option'], [role='switch'], [role='tab'], [role='radio'], [role='checkbox']):not(:disabled, [aria-disabled='true'], [data-disabled])`
/** How far a finger may move between press and lift and still count as a tap rather than a scroll. */
const TAP_SLOP_PX = 10

const pressable = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(PRESSABLE))

/** The finger on a control, and whether its lift has ticked, so the click that follows doesn't tick again. */
let press: { id: number; x: number; y: number } | null = null
let lifted = false

/** Ticks for a click on `target` when it is a control and its lift hasn't, such as a tap that a listener takes over before it reaches here. */
export function tickForPress(target: EventTarget | null) {
  if (lifted) {
    lifted = false
    return
  }
  if (pressable(target)) requestNativeHaptic('selection')
}

/**
 * Ticks on the phone as any control takes a press, the way native controls answer the finger. Listened for once at the
 * document rather than in each control, so the generated components stay untouched. Outside a shell that knows the
 * feels the tick goes nowhere.
 *
 * A tap ticks as the finger lifts, ahead of the click the browser makes of it, which comes later and only after
 * whatever the page does first; a finger that moved, or that the browser took for a scroll, ticks for nothing. A click
 * with no tap before it, such as from a key or a label, ticks on its own.
 */
export function PressHaptics() {
  useEffect(() => {
    const down = (event: PointerEvent) => {
      lifted = false
      press = event.isPrimary && pressable(event.target) ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null
    }
    const cancel = () => (press = null)
    const up = (event: PointerEvent) => {
      const tap = press
      press = null
      if (!tap || tap.id !== event.pointerId || Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > TAP_SLOP_PX) return
      requestNativeHaptic('selection')
      lifted = true
    }
    const click = (event: MouseEvent) => {
      if (event.isTrusted) tickForPress(event.target)
    }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointercancel', cancel, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('click', click, true)
    return () => {
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointercancel', cancel, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('click', click, true)
    }
  }, [])
  return null
}
