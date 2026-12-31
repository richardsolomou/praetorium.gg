import { useEffect, useSyncExternalStore } from 'react'

let sheets = 0
const listeners = new Set<() => void>()
const change = (by: 1 | -1) => {
  sheets += by
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Counts a sheet that rises from the screen's foot until it starts to close. */
export function useCountedSheet(open: boolean) {
  useEffect(() => {
    if (!open) return
    change(1)
    return () => change(-1)
  }, [open])
}

/** Whether a sheet that rises from the screen's foot is open. */
export const useSheetOpen = () =>
  useSyncExternalStore(
    subscribe,
    () => sheets > 0,
    () => false,
  )
