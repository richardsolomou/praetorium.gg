import type { MouseEvent } from 'react'

/** A press with a modifier is the browser's, which opens the link in another tab or window; a plain one is search's own. */
export function pickedElsewhere(event: MouseEvent<HTMLAnchorElement>) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return true
  event.preventDefault()
  return false
}
