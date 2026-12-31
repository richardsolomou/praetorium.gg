import { useSyncExternalStore, useEffect } from 'react'

let open = 0
const listeners = new Set<() => void>()
const change = (by: 1 | -1) => {
  open += by
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Counts the sheet it is drawn in as open, for as long as it shows. */
export function OpenSheet() {
  useEffect(() => {
    change(1)
    return () => change(-1)
  }, [])
  return null
}

/** Whether any sheet or drawer is on screen. */
export const useSheetOpen = () =>
  useSyncExternalStore(
    subscribe,
    () => open > 0,
    () => false,
  )
