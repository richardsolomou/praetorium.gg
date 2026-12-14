import { useEffect } from 'react'
import { requestNativeHaptic } from '../../nativeBridge'

/** Anything a finger presses: buttons, links, menu items, choices and disclosures. Labels are left out because their click reaches the control they label. */
const PRESSABLE = `:is(button, a[href], summary, select, input:is([type='button'], [type='submit'], [type='reset'], [type='checkbox'], [type='radio']), [role='button'], [role='link'], [role='menuitem'], [role='menuitemradio'], [role='menuitemcheckbox'], [role='option'], [role='switch'], [role='tab'], [role='radio'], [role='checkbox']):not(:disabled, [aria-disabled='true'], [data-disabled])`
/** How far a finger may move between press and lift and still count as a tap rather than a scroll. */
const TAP_SLOP_PX = 10
/**
 * A press held longer than this, such as a stepper repeating or a row opening its menu, may end in no click, so it
 * ticks only if its click comes. The same as a stepper's hold delay.
 */
const HELD_MS = 400
/** A press this soon after a scroll catches a moving list, which makes no click. */
const SCROLLED_MS = 100
/** How long after a lift's tick its click may still come; a later click has no tap before it and ticks itself. */
const CLICK_AFTER_LIFT_MS = 1_000

const pressable = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(PRESSABLE))

/** The finger on a control, the last scroll, and when a lift last ticked, so the click that follows doesn't tick again. */
let press: { id: number; x: number; y: number; at: number; target: Element } | null = null
let scrolledAt = -Infinity
let liftedAt = -Infinity

/** Ticks for a click on `target` when it is a control and its lift hasn't, such as a tap that a listener takes over before it reaches here. */
export function tickForPress(target: EventTarget | null) {
  if (performance.now() - liftedAt < CLICK_AFTER_LIFT_MS) {
    liftedAt = -Infinity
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
 * whatever the page does first. A press that may make no click ticks for nothing at its lift: a finger that moved, that
 * the browser took for a scroll, that caught a moving list, or that was held, or a button other than the main one, or a
 * control that has since disabled itself. A click with no tap before it, such as from a key or a label, ticks on its own.
 *
 * Only a finger or a pen ticks at its lift, because the browser holds it to the control it pressed, so a lift within the
 * slop still clicks that control. A mouse or trackpad isn't held: one let go just off a button clicks nothing, so it
 * ticks on its click.
 */
export function PressHaptics() {
  useEffect(() => {
    const down = (event: PointerEvent) => {
      liftedAt = -Infinity
      const tap =
        (event.pointerType === 'touch' || event.pointerType === 'pen') &&
        event.isPrimary &&
        event.button === 0 &&
        event.timeStamp - scrolledAt > SCROLLED_MS &&
        pressable(event.target)
      press = tap ? { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, target: event.target as Element } : null
    }
    const cancel = () => (press = null)
    const scrolled = (event: Event) => (scrolledAt = event.timeStamp)
    const up = (event: PointerEvent) => {
      const tap = press
      press = null
      if (
        !tap ||
        tap.id !== event.pointerId ||
        event.timeStamp - tap.at > HELD_MS ||
        Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > TAP_SLOP_PX ||
        !pressable(tap.target)
      )
        return
      requestNativeHaptic('selection')
      // From the tick, not the lift: a lift handled late, after a stall, would otherwise let its click tick again.
      liftedAt = performance.now()
    }
    const click = (event: MouseEvent) => {
      if (event.isTrusted) tickForPress(event.target)
    }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointercancel', cancel, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('click', click, true)
    // Scrolls of the page and of any scroll area, which don't bubble but are heard while capturing.
    document.addEventListener('scroll', scrolled, { capture: true, passive: true })
    return () => {
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointercancel', cancel, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('click', click, true)
      document.removeEventListener('scroll', scrolled, true)
    }
  }, [])
  return null
}
