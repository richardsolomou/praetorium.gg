import { PostHogErrorBoundary, PostHogProvider, setupReactErrorHandler } from '@posthog/react'
import { posthog } from 'posthog-js'
import type { ReactNode } from 'react'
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
 * Sends each error React recovers from, such as a hydration mismatch, with the component stack that names where it
 * happened. React's default hands it to `reportError`, which exception autocapture would send a second time, so this
 * only logs it.
 */
export const onRecoverableError = bundledPostHog ? setupReactErrorHandler(posthog, (_event, error) => console.error(error)) : undefined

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
