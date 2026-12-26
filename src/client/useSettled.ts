import { useEffect, useState } from 'react'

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
