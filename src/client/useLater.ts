import { startTransition, useEffect, useState } from 'react'

/** How long a value waits for something more urgent at most. */
const HOLD_MS = 150

/**
 * The value a render behind, even inside a transition, where `useDeferredValue` gives the new one at once; while
 * `held`, it lets a more urgent answer draw first.
 */
export function useLater<T>(value: T, held = false): T {
  const [later, setLater] = useState(() => value)
  useEffect(() => {
    const follow = () => startTransition(() => setLater(() => value))
    if (!held) return follow()
    const timer = setTimeout(follow, HOLD_MS)
    return () => clearTimeout(timer)
  }, [value, held])
  return later
}
