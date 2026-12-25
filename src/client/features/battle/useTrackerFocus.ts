import { type TouchEvent, useEffect, useRef, useState } from 'react'
import type { BattleView } from '../../../core/battleView'
import { advanceOnboarding, ONBOARDING_FOCUS_EVENT, storedOnboardingFocus, type OnboardingFocus } from '../onboarding/onboarding'

export const VIEWS = ['yours', 'battle', 'theirs'] as const
export type Focus = (typeof VIEWS)[number]

/** The panel a narrow screen shows, which the guide moves to the one its step points at. */
export function useTrackerFocus(view: BattleView) {
  const [focus, setFocus] = useState<Focus>('yours')
  useEffect(() => {
    if (view.status !== 'setup') advanceOnboarding('battle', 'battle-setup-begin', 'battle-live-score')
  }, [view.status])
  useEffect(() => {
    const reveal = (next: OnboardingFocus | undefined) => {
      if (next?.step === 'battle-live-side') setFocus('yours')
      if (next?.step === 'battle-live-options' || next?.step === 'battle-live-report') setFocus('battle')
    }
    reveal(storedOnboardingFocus(view.viewerId ?? ''))
    const changed = (event: Event) => reveal((event as CustomEvent<OnboardingFocus | undefined>).detail)
    window.addEventListener(ONBOARDING_FOCUS_EVENT, changed)
    return () => window.removeEventListener(ONBOARDING_FOCUS_EVENT, changed)
  }, [view.viewerId])
  return [focus, setFocus] as const
}

/**
 * A swipe that starts in something that scrolls sideways is left to it, and so is one in a dialog, whose
 * touches React passes up through the portal's owners.
 */
export function useSwipe(onStep: (step: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number } | null>(null)
  return {
    onTouchStart: (event: TouchEvent) => {
      const touch = event.touches[0]
      const target = event.target as Element
      start.current =
        touch &&
        event.touches.length === 1 &&
        event.currentTarget.contains(target) &&
        !target.closest('[data-swipe-ignore], input, textarea, [role="slider"]') &&
        !scrollsSideways(target)
          ? { x: touch.clientX, y: touch.clientY }
          : null
    },
    onTouchEnd: (event: TouchEvent) => {
      const from = start.current
      const touch = event.changedTouches[0]
      start.current = null
      if (!from || !touch) return
      const [dx, dy] = [touch.clientX - from.x, touch.clientY - from.y]
      if (Math.abs(dx) >= 64 && Math.abs(dx) > 2 * Math.abs(dy)) onStep(dx < 0 ? 1 : -1)
    },
  }
}

function scrollsSideways(target: Element | null) {
  for (let node = target; node && node !== document.body; node = node.parentElement)
    if (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true
  return false
}
