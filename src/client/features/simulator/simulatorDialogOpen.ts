import { useEffect, useSyncExternalStore } from 'react'

let open = 0
const listeners = new Set<() => void>()

function change(by: number) {
  open += by
  for (const listener of listeners) listener()
}

/** Counts a mounted simulator dialog, whose setup lives only in memory, so a page reload would lose it. */
export function useSimulatorDialogOpen() {
  useEffect(() => {
    change(1)
    return () => change(-1)
  }, [])
}

/** Whether a simulator dialog is open, minimized or not, so the release notice holds its Refresh back until it closes. */
export const useSimulating = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => open > 0,
    () => false,
  )
