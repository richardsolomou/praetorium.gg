import { PostHogErrorBoundary, PostHogProvider, setupReactErrorHandler } from '@posthog/react'
import { posthog } from 'posthog-js'
import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { bundledPostHog } from '../contracts/posthog'
import { abandonPostHog, postHogConnected, watchPostHog } from './deferredPostHog'
import { leftBeforeHydrated } from './firstPage'
import { pageTranslated } from './pageTranslation'
import { shownByRoute } from './routeErrors'

let starting: Promise<void> | undefined

/** Downloads the SDK and hands it every call made so far. */
export function startPostHog() {
  if (!bundledPostHog) return undefined
  const environment = bundledPostHog
  starting ??= import('./posthogSdk')
    .then(({ startPostHogSdk }) => startPostHogSdk(environment))
    .catch(abandonPostHog)
    .finally(() => {
      window.removeEventListener('error', captureEarly)
      window.removeEventListener('unhandledrejection', captureEarly)
    })
  return starting
}

/** Stands in for exception autocapture, and starts the SDK at once since a failed page may never hydrate. */
function captureEarly(event: ErrorEvent | PromiseRejectionEvent) {
  const error: unknown = 'reason' in event ? event.reason : event.error
  if (!error) return
  posthog.captureException(error)
  void startPostHog()
}

if (bundledPostHog && typeof window !== 'undefined') {
  window.addEventListener('error', captureEarly)
  window.addEventListener('unhandledrejection', captureEarly)
}

function startWhenIdle() {
  if (!window.requestIdleCallback) {
    const timer = setTimeout(startPostHog, 500)
    return () => clearTimeout(timer)
  }
  const idle = window.requestIdleCallback(() => void startPostHog(), { timeout: 2_000 })
  return () => window.cancelIdleCallback(idle)
}

/** Reading or changing who PostHog knows the browser as needs the SDK itself. */
export const usePostHogConnected = () => useSyncExternalStore(watchPostHog, postHogConnected, () => false)

/** React's own words for a page that differs from the server's, as development and production builds print them. */
const HYDRATION_MISMATCH = /^(Hydration failed|Minified React error #418;)/

/**
 * Whether a recovered error says nothing new: a route's error page has already dealt with its cause, the player had left
 * the page it came from, or the browser translated the page before React read it.
 */
function alreadyExplained(error: unknown) {
  if (!(error instanceof Error)) return false
  return shownByRoute(error.cause) || leftBeforeHydrated() || (pageTranslated() && HYDRATION_MISMATCH.test(error.message))
}

/**
 * Hydrates the server's page. Each error React recovers from,
 * such as a hydration mismatch, goes to PostHog with the component stack that names where it happened. React's default
 * reporting raises it on `window` too, where exception autocapture would send it a second time, so it is only logged.
 */
export function hydrate(container: Document | Element, children: ReactNode) {
  if (!bundledPostHog) return hydrateRoot(container, children)
  const report = setupReactErrorHandler(posthog, (_event, error) => console.error(error))
  return hydrateRoot(container, children, {
    onRecoverableError: (error, info) => (alreadyExplained(error) ? console.error(error) : report(error, info)),
  })
}

/**
 * Gives components `usePostHog()` and the feature flag hooks, and captures render errors from routes without their own
 * `errorComponent` when PostHog is on.
 */
export function PostHogIntegration({ children }: { children: ReactNode }) {
  useEffect(startWhenIdle, [])
  return (
    <PostHogProvider client={posthog}>
      {bundledPostHog ? (
        <PostHogErrorBoundary
          fallback={<main className="mx-auto max-w-2xl px-6 py-16">Something went wrong. Reload the page to try again.</main>}
        >
          {children}
        </PostHogErrorBoundary>
      ) : (
        children
      )}
    </PostHogProvider>
  )
}
