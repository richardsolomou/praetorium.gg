import { createContext, memo, startTransition, useContext, useEffect, useState, type ReactNode } from 'react'

/** True outside `ScreenHydration`, where no page the server drew is waiting to hydrate. */
const ScreenHydrated = createContext(true)

/**
 * Skips its own render when only the context above it changed. React looks for boundaries still to hydrate below a component
 * that skips, so a boundary directly under the provider would be passed over.
 */
const Unchanged = memo(function Unchanged({ children }: { children: ReactNode }) {
  return children
})

/**
 * Tells `AfterScreenHydrates` below it when React has hydrated the whole screen it wraps.
 *
 * The shell hydrates first and the screen in its Suspense boundary later, so the shell's effects run in between. A changed
 * context reaches every boundary still to hydrate, and React hydrates those before it commits the change. The change is a
 * transition, so that hydration still runs in small steps a press can interrupt.
 */
export function ScreenHydration({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => startTransition(() => setHydrated(true)), [])
  return (
    <ScreenHydrated value={hydrated}>
      <Unchanged>{children}</Unchanged>
    </ScreenHydrated>
  )
}

/**
 * Mounts what fills the screen's queries from this device once the screen has hydrated. An answer the server's page lacks,
 * restored any earlier, makes the screen's first render differ from the page, and React throws the page away with every
 * press on it.
 */
export function AfterScreenHydrates({ children }: { children: ReactNode }) {
  return useScreenHydrated() ? children : null
}

/** The same wait for a component that also has work to do before then. */
export const useScreenHydrated = () => useContext(ScreenHydrated)
