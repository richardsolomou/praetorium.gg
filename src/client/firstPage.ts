declare global {
  interface Window {
    /** The path the server drew this page for. */
    PraetoriumOpenedAt?: string
  }
}

/**
 * Runs in the document head, because a player can go back while the application is still loading, and by the time React
 * starts the address is already that of another page. A second run keeps the first answer.
 */
export const FIRST_PAGE_SCRIPT = 'window.PraetoriumOpenedAt=window.PraetoriumOpenedAt||location.pathname'

let screenUp = false

/** Notes that React has taken over the whole of the page on screen. */
export function noteScreenHydrated() {
  screenUp = true
}

/**
 * Whether the player opened another page before React had taken over the first. React and the router then trip over the
 * page being left, recover, and draw the one asked for.
 */
export const leftBeforeHydrated = () =>
  !screenUp && window.PraetoriumOpenedAt !== undefined && window.location.pathname !== window.PraetoriumOpenedAt
