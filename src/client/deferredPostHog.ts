import type { CaptureResult, PostHog } from 'posthog-js'
import { bundledPostHog } from '../contracts/posthog'

/**
 * What `posthog-js` resolves to in a build (vite.config.ts), so the SDK downloads once the page answers presses. Calls made
 * before then run in order when it arrives; reads answer as an SDK that never loaded.
 */
let sdk: PostHog | undefined
let waiting: ((client: PostHog) => void)[] | undefined = bundledPostHog && typeof window !== 'undefined' ? [] : undefined
const watchers = new Set<() => void>()

/** `then` answered as a method would make a promise of it, which never settles. */
const PROPERTIES = new Set<PropertyKey>(['__loaded', 'config', 'conversations', 'featureFlags', 'then'])
const READS = new Set<PropertyKey>(['get_property', 'get_session_id', 'get_distinct_id', 'isFeatureEnabled', '_is_bot'])

/** More than a page makes before the SDK arrives, so one that never does can't fill memory. */
const WAITING_MAX = 500

function wait(call: (client: PostHog) => void) {
  if (waiting && waiting.length < WAITING_MAX) waiting.push(call)
}

/**
 * The SDK stamps an event with the page it is sent from, which by then may be another one. The page left is named without
 * its query, whose ad click IDs only the SDK masks.
 */
function pageNow() {
  const { href, pathname } = window.location
  return () => (window.location.href === href ? {} : { $current_url: href.replace(/[?#].*/, ''), $pathname: pathname })
}

const captureLater: PostHog['capture'] = (event, properties, options) => {
  if (!waiting) return undefined
  const page = pageNow()
  const timestamp = options?.timestamp ?? new Date()
  wait((client) => client.capture(event, { ...page(), ...properties }, { ...options, timestamp }))
  return { uuid: '', event, properties: properties ?? {}, timestamp } satisfies CaptureResult
}

const captureExceptionLater: PostHog['captureException'] = (error, properties) => {
  if (!waiting) return undefined
  const page = pageNow()
  wait((client) => client.captureException(error, { ...page(), ...properties }))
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
    if (key === 'capture') return captureLater
    if (key === 'captureException') return captureExceptionLater
    return (...args: unknown[]) => {
      if (!READS.has(key)) wait((client) => (Reflect.get(client, key) as (...given: unknown[]) => unknown).apply(client, args))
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

export const postHogConnected = () => sdk !== undefined

export function watchPostHog(onChange: () => void) {
  watchers.add(onChange)
  return () => void watchers.delete(onChange)
}
