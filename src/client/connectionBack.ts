/**
 * Calls `retry` when the browser reports the network back or the page returns to the foreground, and returns the call
 * that stops it. A socket the system dropped while the app was away fails without any `online` event, so the
 * foreground is the only moment to try again.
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
