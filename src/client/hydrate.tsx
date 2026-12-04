import { setupReactErrorHandler, type PostHog } from '@posthog/react'
import { posthog } from 'posthog-js'
import type { ReactNode } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { bundledPostHog } from '../contracts/posthog'

/**
 * Hydrates the server's page. Each error React recovers from, such as a hydration mismatch, goes to PostHog with the
 * component stack that names where it happened. React's default reporting raises it on `window` too, where exception
 * autocapture would send it a second time, so it is only logged.
 */
export function hydrate(container: Document | Element, children: ReactNode, client: PostHog | undefined = bundledPostHog && posthog) {
  if (!client) return hydrateRoot(container, children)
  return hydrateRoot(container, children, { onRecoverableError: setupReactErrorHandler(client, (_event, error) => console.error(error)) })
}
