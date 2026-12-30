let openedAt: string | null = null
let screenUp = false

/** Notes the address the server's page was drawn for, as React starts on it. */
export function noteFirstPage() {
  openedAt = window.location.pathname
}

/** Notes that React has taken over the whole of the page on screen. */
export function noteScreenHydrated() {
  screenUp = true
}

/**
 * Whether the player opened another page before React had taken over the first. React and the router then trip over the
 * page being left, recover, and draw the one asked for.
 */
export const leftBeforeHydrated = () => !screenUp && openedAt !== null && window.location.pathname !== openedAt
