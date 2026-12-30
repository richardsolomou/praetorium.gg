import { createContext, memo, startTransition, useContext, useEffect, useState, type ReactNode } from 'react'
import { noteScreenHydrated } from '../../firstPage'

/** True outside `ScreenHydration`, where no page the server drew is waiting to hydrate. */
const ScreenHydrated = createContext(true)

/**
 * React looks for boundaries still to hydrate below a component that skips its render, so one directly under the provider
 * would be passed over.
 */
const Unchanged = memo(function Unchanged({ children }: { children: ReactNode }) {
  return children
})

/**
 * A changed context reaches every boundary still to hydrate, and React hydrates those before committing it; as a transition,
 * that hydration runs in small steps a press can interrupt.
 */
export function ScreenHydration({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => startTransition(() => setHydrated(true)), [])
  useEffect(() => {
    if (hydrated) noteScreenHydrated()
  }, [hydrated])
  return (
    <ScreenHydrated value={hydrated}>
      <Unchanged>{children}</Unchanged>
    </ScreenHydrated>
  )
}

/**
 * An answer the server's page lacks, restored any earlier, makes the first render differ, and React throws the page away with
 * every press on it.
 */
export function AfterScreenHydrates({ children }: { children: ReactNode }) {
  return useScreenHydrated() ? children : null
}

/** The same wait for a component that also has work to do before then. */
export const useScreenHydrated = () => useContext(ScreenHydrated)
