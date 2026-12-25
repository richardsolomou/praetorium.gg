/**
 * Returns the call that stops it; a socket the system dropped while away fails without an `online` event, so the
 * foreground also retries.
 */
export function onConnectionBack(retry: () => void) {
  const visible = () => {
    if (document.visibilityState === 'visible') retry()
  }
  window.addEventListener('online', retry)
  document.addEventListener('visibilitychange', visible)
  return () => {
    window.removeEventListener('online', retry)
    document.removeEventListener('visibilitychange', visible)
  }
}
