import type { PostHog } from 'posthog-js'
import { posthog } from 'posthog-js/dist/module.slim.js'
import type { PostHogEnvironment } from '../contracts/posthog'
import { applicationPostHogOptions } from '../posthog'
import { connectPostHog } from './deferredPostHog'
import { postHogOptions } from './posthogOptions'

export function startPostHogSdk(environment: PostHogEnvironment) {
  // The slim entry's types carry separate private members from the default entry's, which the app's imports name.
  const client = posthog as unknown as PostHog
  if (!client.__loaded) {
    client.init(environment.projectToken, {
      ...postHogOptions(environment, window.location.hostname),
      ...applicationPostHogOptions(window.location.pathname),
    })
  }
  connectPostHog(client)
}
