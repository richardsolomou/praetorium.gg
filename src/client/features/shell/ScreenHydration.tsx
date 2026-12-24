import { createContext, startTransition, useContext, useEffect, useState, type ReactNode } from 'react'

const ScreenHydrated = createContext(false)

/**
 * Tells `AfterScreenHydrates` below it when React has hydrated the whole screen it wraps.
 *
 * The shell hydrates first and the screen in its Suspense boundary later, so the shell's effects run in between. A changed
 * context reaches every boundary still to hydrate, and React hydrates those before it commits the change. The change is a
 * transition, so it waits for a screen whose code is still loading rather than drawing the screen again without the page.
 */
export function ScreenHydration({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => startTransition(() => setHydrated(true)), [])
  return <ScreenHydrated value={hydrated}>{children}</ScreenHydrated>
}

/**
 * Mounts what fills the screen's queries from this device once the screen has hydrated. An answer the server's page lacks,
 * restored any earlier, makes the screen's first render differ from the page, and React throws the page away with every
 * press on it.
 */
export function AfterScreenHydrates({ children }: { children: ReactNode }) {
  return useContext(ScreenHydrated) ? children : null
}
