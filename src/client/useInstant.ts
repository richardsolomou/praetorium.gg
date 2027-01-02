import { startTransition, useOptimistic } from 'react'

/**
 * A control's value, drawn in the press's own frame, while everything that follows from the change draws
 * behind it in a transition that later presses interrupt.
 */
export function useInstant<T>(value: T, commit: (next: T) => void) {
  const [shown, show] = useOptimistic(value)
  const change = (next: T) =>
    startTransition(() => {
      show(() => next)
      commit(next)
    })
  return [shown, change] as const
}
