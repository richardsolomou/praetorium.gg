import { PostHogErrorBoundary, PostHogProvider, setupReactErrorHandler } from '@posthog/react'
import { posthog } from 'posthog-js'
import type { ReactNode } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { bundledPostHog } from '../contracts/posthog'
import { applicationPostHogOptions } from '../posthog'
import { postHogOptions } from './posthogOptions'

// Initialized when the browser first loads this module, before hydration, so effects in any component can capture.
if (bundledPostHog && typeof window !== 'undefined' && !posthog.__loaded) {
  posthog.init(bundledPostHog.projectToken, {
    ...postHogOptions(bundledPostHog, window.location.hostname),
    ...applicationPostHogOptions(window.location.pathname),
  })
}

/**
 * Hydrates the server's page once PostHog is set up, which importing this module does. Each error React recovers from,
 * such as a hydration mismatch, goes to PostHog with the component stack that names where it happened. React's default
 * reporting raises it on `window` too, where exception autocapture would send it a second time, so it is only logged.
 */
export function hydrate(container: Document | Element, children: ReactNode) {
  if (!bundledPostHog) return hydrateRoot(container, children)
  return hydrateRoot(container, children, { onRecoverableError: setupReactErrorHandler(posthog, (_event, error) => console.error(error)) })
}

/**
 * Gives components `usePostHog()` and the feature flag hooks, and captures render errors from routes without their own
 * `errorComponent` when PostHog is on.
 */
export function PostHogIntegration({ children }: { children: ReactNode }) {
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
