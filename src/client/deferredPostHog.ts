import type { PostHog } from 'posthog-js'
import { bundledPostHog } from '../contracts/posthog'

/**
 * What `posthog-js` resolves to in a build (vite.config.ts), so the SDK downloads once the page answers presses. Calls made
 * before then run in order when it arrives; reads answer as an SDK that never loaded.
 */
let sdk: PostHog | undefined
let waiting: ((client: PostHog) => void)[] | undefined = bundledPostHog && typeof window !== 'undefined' ? [] : undefined
const watchers = new Set<() => void>()

const PROPERTIES = new Set<PropertyKey>(['__loaded', 'config', 'conversations', 'featureFlags'])
const READS = new Set<PropertyKey>(['get_property', 'get_session_id', 'get_distinct_id', 'isFeatureEnabled', '_is_bot'])

/** The SDK stamps an event with the moment and page it is sent from, which by then may be another page. */
const capturedHere: PostHog['capture'] = (event, properties, options) => {
  const page = { $current_url: window.location.href.replace(/#.*/, ''), $pathname: window.location.pathname }
  const timestamp = options?.timestamp ?? new Date()
  waiting?.push((client) => client.capture(event, { ...page, ...properties }, { ...options, timestamp }))
  return undefined
}

export const posthog = new Proxy<PostHog>(Object.create(null), {
  get(own, key) {
    if (Object.hasOwn(own, key)) return Reflect.get(own, key)
    if (sdk) {
      const value: unknown = Reflect.get(sdk, key)
      return typeof value === 'function' ? value.bind(sdk) : value
    }
    if (typeof key === 'symbol' || PROPERTIES.has(key)) return undefined
    if (key === 'capture') return capturedHere
    return (...args: unknown[]) => {
      if (!READS.has(key)) waiting?.push((client) => (Reflect.get(client, key) as (...given: unknown[]) => unknown).apply(client, args))
    }
  },
})

export function connectPostHog(client: PostHog) {
  sdk = client
  const calls = waiting ?? []
  waiting = undefined
  for (const call of calls) call(client)
  for (const watcher of watchers) watcher()
}

/** The SDK could not be downloaded, so nothing will ever take the calls. */
export function abandonPostHog() {
  waiting = undefined
}

export const postHogConnected = () => sdk !== undefined

export function watchPostHog(onChange: () => void) {
  watchers.add(onChange)
  return () => void watchers.delete(onChange)
}
