import { useEffect, useState, type ComponentType } from 'react'

/** Never suspends the hydrating tree. */
export function useLoadedComponent<Props>(load: () => Promise<ComponentType<Props>>, enabled = true) {
  const [Component, setComponent] = useState<ComponentType<Props> | null>(null)
  useEffect(() => {
    if (!enabled || Component) return
    let active = true
    void load().then(
      (loaded) => {
        if (active) setComponent(() => loaded)
      },
      () => {
        // A failed load can retry when the component is requested again.
      },
    )
    return () => {
      active = false
    }
  }, [load, enabled, Component])
  return Component
}
