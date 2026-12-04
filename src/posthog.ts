import { posthog, type BeforeSendFn, type CaptureLogOptions, type PostHogConfig, type Properties } from 'posthog-js'
import { version } from '../package.json'
import { nativeBridgeVersion } from './client/nativeBridge'

const FEATURES = {
  '': 'home',
  rosters: 'rosters',
  battles: 'battles',
  leagues: 'tournaments',
  tournaments: 'tournaments',
  factions: 'factions',
  rules: 'rules',
  missions: 'missions',
  'mission-packs': 'missions',
  'force-dispositions': 'force-dispositions',
  simulator: 'simulator',
  docs: 'docs',
  friends: 'friends',
  invite: 'friends',
  users: 'players',
  leaderboard: 'players',
  'sign-in': 'account',
  signin: 'account',
  'reset-password': 'account',
  'delete-account': 'account',
  'native-auth': 'account',
  profile: 'account',
  admin: 'admin',
  groups: 'groups',
  join: 'battles',
  collection: 'collection',
  'whats-new': 'whats-new',
  'mission-matchups': 'missions',
  search: 'search',
  guides: 'docs',
  'mcp-consent': 'agents',
  'data-updates': 'data-updates',
  support: 'support',
  feedback: 'support',
  privacy: 'legal',
  terms: 'legal',
  sources: 'legal',
  more: 'navigation',
  notifications: 'notifications',
} as const

export function telemetryFeature(pathname: string) {
  const area = pathname.split('/')[1] ?? ''
  return Object.hasOwn(FEATURES, area) ? FEATURES[area as keyof typeof FEATURES] : 'other'
}

export const browserEventContext: BeforeSendFn = (event) => {
  if (typeof window === 'undefined') return event
  let pathname = typeof event.properties.$pathname === 'string' ? event.properties.$pathname : window.location.pathname
  if (event.event === '$web_vitals' && typeof event.properties.$current_url === 'string') {
    try {
      pathname = new URL(event.properties.$current_url).pathname
    } catch {
      // A malformed metric URL must not interrupt capture.
    }
  }
  return {
    ...event,
    properties: {
      ...event.properties,
      feature: telemetryFeature(pathname),
      surface: nativeBridgeVersion() === undefined ? 'web' : 'native',
    },
  }
}

/**
 * Browser noise with nothing to act on: a cross-origin script hides its error, a resize observer skips a frame,
 * Outlook's link scanner rejects with its own message when it opens the page, and a browser abandons a page transition
 * when the tab hides or the window resizes. The SDK prefixes a DOMException's message with its name.
 */
const UNACTIONABLE_EXCEPTIONS = [
  /^Script error\.?$/,
  /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/,
  /^Non-Error promise rejection captured with value: Object Not Found Matching Id:\d+, MethodName:\w+, ParamCount:\d+$/,
  /^(InvalidStateError: )?Transition was aborted because of invalid state/,
  /^(InvalidStateError: )?Skipping view transition because viewport size changed$/,
]

export const dropUnactionableExceptions: BeforeSendFn = (event) => {
  const list: unknown = event.properties.$exception_list
  if (event.event !== '$exception' || !Array.isArray(list) || !list.length) return event
  const unactionable = list.every((exception: { value?: unknown }) =>
    UNACTIONABLE_EXCEPTIONS.some((pattern) => typeof exception.value === 'string' && pattern.test(exception.value)),
  )
  return unactionable ? null : event
}

/**
 * Address parameters that hold a secret: reset and invite tokens, an MCP consent request's OAuth state, PKCE challenge
 * and signature, and the session an app's link request puts in the fragment.
 */
const PRIVATE_URL_PARAMS = ['token', 'state', 'code_challenge', 'sig', 'session']

// Covers the fragment as well as the query. Stops at a quote or backslash so a value inside serialized JSON keeps the JSON valid.
const PRIVATE_URL_PARAM = new RegExp(`([?&#](?:${PRIVATE_URL_PARAMS.join('|')})=)[^&#\\s"'\\\\]+`, 'g')

/** Masks the private parameters of every address in `text` the way the SDK masks them in event URLs. */
function maskPrivateUrlParams(text: string) {
  return text.replace(PRIVATE_URL_PARAM, '$1<MASKED>')
}

function maskJson<T>(value: T): T {
  const json = JSON.stringify(value)
  const masked = maskPrivateUrlParams(json)
  return masked === json ? value : JSON.parse(masked)
}

/** rrweb's plugin events, which carry replay's console output and network requests uncompressed. */
const REPLAY_PLUGIN_EVENT = 6

/**
 * The SDK masks `$current_url` but not the referrer, which keeps the full address of the page before on this site, an
 * exception's stack, which a server error flattened for the browser can take from the page address, or replay's
 * console and network records. Replay's page snapshots are left alone: they are large and compressed.
 */
export const maskPrivateUrls: BeforeSendFn = (event) => {
  if (event.event !== '$snapshot') {
    const { properties, $set, $set_once } = event
    return { ...event, ...maskJson({ properties, $set, $set_once }) }
  }
  const data: unknown = event.properties.$snapshot_data
  if (!Array.isArray(data)) return event
  const $snapshot_data = data.map((entry: { type?: unknown }) => (entry?.type === REPLAY_PLUGIN_EVENT ? maskJson(entry) : entry))
  return { ...event, properties: { ...event.properties, $snapshot_data } }
}

/** The page a native sign-in passes through, whose address fragment carries what the provider answered for the shell. */
const NATIVE_AUTH = /^\/native-auth\/?$/

/** The address a log record names: the native sign-in page's without its fragment, as the SDK drops it there. */
function logPageAddress({ hash, href, pathname }: Pick<Location, 'hash' | 'href' | 'pathname'>) {
  return NATIVE_AUTH.test(pathname) && hash ? href.slice(0, -hash.length) : href
}

/**
 * Captured console output can quote the page address in its body and attributes. The SDK adds `url.full` after this
 * hook, unmasked, unless the record already has one, so it is set here; a record buffered before the logs script
 * loaded gets the address at send time.
 */
export const maskLogUrls = (record: CaptureLogOptions): CaptureLogOptions => ({
  ...record,
  body: maskPrivateUrlParams(record.body),
  attributes: {
    ...Object.fromEntries(
      Object.entries(record.attributes ?? {}).map(([key, value]) => [key, typeof value === 'string' ? maskPrivateUrlParams(value) : value]),
    ),
    ...(typeof window === 'undefined' ? {} : { 'url.full': maskPrivateUrlParams(logPageAddress(window.location)) }),
  },
})

let impersonating = false

/** While an admin views as a player, the app is the admin's, so it must not count as the player's or the admin's use. */
export function setImpersonating(value: boolean) {
  impersonating = value
}

export const dropWhileImpersonating: BeforeSendFn = (event) =>
  impersonating && event?.event !== 'admin_impersonation_stopped' ? null : event

const held: [event: string, properties: Properties][] = []

/** Captures now or once the SDK loads: the provider initialises it in an effect, after its children's effects on the first render. */
export function captureWhenLoaded(event: string, properties: Properties) {
  if (posthog.__loaded) posthog.capture(event, properties)
  else held.push([event, properties])
}

const POSTHOG_SERVICE = { serviceName: 'praetorium', serviceVersion: version, environment: import.meta.env.MODE }

export const POSTHOG_BROWSER_OPTIONS = {
  capture_exceptions: true,
  capture_performance: true,
  capture_dead_clicks: true,
  mask_personal_data_properties: true,
  custom_personal_data_properties: PRIVATE_URL_PARAMS,
  session_recording: { maskAllInputs: true },
  before_send: [dropWhileImpersonating, dropUnactionableExceptions, maskPrivateUrls, browserEventContext],
  // Browser logs and metrics have always reported as `praetorium`, which saved log views and alerts filter on.
  logs: { ...POSTHOG_SERVICE, beforeSend: maskLogUrls },
  metrics: POSTHOG_SERVICE,
  loaded: (client) => {
    for (const [event, properties] of held.splice(0)) client.capture(event, properties)
  },
} satisfies Partial<PostHogConfig>

/** A battle's stream overlay, laid over someone's video for a whole game with nobody using it. */
export const STREAM_OVERLAY = /^\/battles\/[^/]+\/overlay\/?$/

/**
 * The application's options over the recipe's. A stream overlay stays open for a whole game with nobody using it, so
 * there is no session worth replaying. Replay records the native sign-in page's address with its fragment before the
 * page clears it, past `maskPrivateUrls`, so the SDK drops fragments there.
 */
export function applicationPostHogOptions(pathname: string): Partial<PostHogConfig> {
  if (STREAM_OVERLAY.test(pathname)) return { ...POSTHOG_BROWSER_OPTIONS, disable_session_recording: true }
  if (NATIVE_AUTH.test(pathname)) return { ...POSTHOG_BROWSER_OPTIONS, disable_capture_url_hashes: true }
  return POSTHOG_BROWSER_OPTIONS
}
