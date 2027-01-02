import { startTransition, useEffect, useState } from 'react'

export const SETTLE_MS = 150

/**
 * Holding a stepper is one intent, so datasheet queries keyed on a whole roster wait for the pause rather than asking
 * for every count passed through.
 */
export function useSettled<T>(value: T, delay = SETTLE_MS): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timeout = window.setTimeout(() => setSettled(value), delay)
    return () => window.clearTimeout(timeout)
  }, [value, delay])
  return settled
}

/**
 * As `useSettled`, but a change after a pause settles in the render that brings it, so only the rest of a run of them
 * waits for its end.
 */
export function usePromptlySettled<T>(value: T, delay = SETTLE_MS): T {
  const [state, setState] = useState({ latest: value, settled: value, running: false })
  const current = state.latest === value ? state : { latest: value, settled: state.running ? state.settled : value, running: true }
  if (current !== state) setState(current)
  useEffect(() => {
    if (!state.running) return
    const timeout = window.setTimeout(
      () => startTransition(() => setState((last) => ({ ...last, settled: last.latest, running: false }))),
      delay,
    )
    return () => window.clearTimeout(timeout)
  }, [state, delay])
  return current.settled
}
