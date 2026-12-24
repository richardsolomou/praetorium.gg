import { useSyncExternalStore } from 'react'

const unchanging = () => () => {}

/** `server` on the server and while hydrating, then the browser's value, which does not change while the page is open. */
export function useClientValue<T>(read: () => T, server: T) {
  return useSyncExternalStore(unchanging, read, () => server)
}

const inBrowser = () => true

/** False on the server and while hydrating, so browser-only work waits for the browser's first render. */
export const useHydrated = () => useClientValue(inBrowser, false)

/** The locale the server's page puts names in order by, and its hydration too, as the two can order the same names differently. */
export const FIRST_FRAME_LOCALE = 'en'

/** The locale to put names in order by: the reader's own (`undefined`), once hydrated. */
export const useNameLocale = () => useClientValue<string | undefined>(ownLocale, FIRST_FRAME_LOCALE)
const ownLocale = () => undefined
