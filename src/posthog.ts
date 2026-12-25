import { posthog, type BeforeSendFn, type CaptureLogOptions, type PostHogConfig, type Properties } from 'posthog-js'
import { version } from '../package.json'
import { nativeAppUpdate, nativeBridgeVersion } from './client/nativeBridge'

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
  apps: 'apps',
  status: 'status',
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

function telemetryPageKind(pathname: string) {
  const [area, item, section, ...rest] = pathname.split('/').filter(Boolean)
  switch (area) {
    case 'leaderboard':
      return 'leaderboard'
    case 'users':
      return item ? 'player-profile' : undefined
    case 'factions': {
      const reference = section === 'rules' ? rest.slice(1) : section === 'reference' ? rest : [section, ...rest]
      if (reference[0] === 'datasheets') return reference[1] ? 'datasheet' : 'datasheet-index'
      if (reference[0] === 'detachments') return 'detachment'
      return item ? 'faction' : 'faction-index'
    }
    case 'rules':
      return section ? 'rules-section' : item ? 'rules-document' : 'rules-index'
    case 'missions':
      if (section === 'secondaries') return 'secondary-mission'
      if (section === 'matchups') return 'mission-matchup'
      return item ? 'mission-pack' : 'mission-index'
    case 'force-dispositions':
      return item ? 'force-disposition' : 'force-disposition-index'
    case 'docs':
      return item ? 'guide' : 'guide-index'
    case 'data-updates':
      return item ? 'data-update' : 'data-update-index'
  }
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
  const pageKind = event.event === '$pageview' ? telemetryPageKind(pathname) : undefined
  return {
    ...event,
    properties: {
      ...event.properties,
      feature: telemetryFeature(pathname),
      ...(pageKind ? { page_kind: pageKind } : {}),
      surface: nativeBridgeVersion() === undefined ? 'web' : 'native',
      ...nativeAppUpdate(),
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
 * and signature, the session an app's link request puts in the fragment, a server function's arguments, which a read
 * sends in the query and which name the invite it opens, and the tournament or group (`sealedEvent`, once `league`) and
 * event a list page or an old link names, which lead to a private tournament or group as its address does.
 * Also mask search text, saved folder and comparison selections, a simulator's shared matchup, battle and game links
 * carried in a page's query, and roster imports carried in fragments.
 */
const PRIVATE_URL_PARAMS = [
  'token',
  'state',
  'code_challenge',
  'sig',
  'session',
  'payload',
  'sealedEvent',
  'league',
  'event',
  'q',
  'folder',
  'tag',
  'compare',
  's',
  'game',
  'battle',
  'd',
  'code',
  'listname',
]

/**
 * Address paths whose next segment is an invite: a friend's, a battle's join link, a group's address, which is a private
 * group's invite link, and a tournament's, which is a private tournament's (the old `/clubs` and `/leagues` addresses lead there).
 */
const PRIVATE_URL_PATHS = ['invite', 'battles/join', 'groups', 'clubs', 'leagues', 'tournaments']

/**
 * A delimiter as it reads in an address encoded up to `depth` times inside another, such as the sign-in page's `next`
 * (1) or a `next` inside that (2). An address may mix depths, as `/invite%2F…` does, and still route.
 */
const delimiter = (depth: number, plain: string, codes: string) => (depth ? `(?:${plain}|%(?:25){0,${depth - 1}}(?:${codes}))` : plain)

/**
 * A parameter's value at `depth`, which ends at its own address's delimiters or an enclosing one's, so an escaped `&`
 * inside a value is masked with it. It also ends at a quote or backslash, so a value inside serialized JSON keeps the
 * JSON valid.
 */
const paramValue = (depth: number, plain: string, codes: string) =>
  depth ? `(?:[^%${plain}\\s"'\\\\]|%(?!(?:25){0,${depth - 1}}(?:${codes}))[0-9A-F]{2})+` : `[^${plain}\\s"'\\\\]+`

/**
 * An invite segment: base64url, or percent escapes of it, so it ends at any delimiter, plain or escaped up to twice. An
 * address may carry its own query escaped, as `next=/battles/join/…%3Fside%3D1` does, and that query stays readable.
 */
const SEGMENT = `(?:[^%/?#&\\s"'\\\\]|%(?!(?:25){0,2}(?:2F|3F|23|26))[0-9A-F]{2})+`

/**
 * The word `sample`, any of its letters percent-escaped as the router still reads it, also inside an address another
 * one carries, as the account menu's sign-in link does with the current page.
 */
const SAMPLE = 'sample'
  .split('')
  .map((letter) => `(?:${letter}|%(?:25){0,2}${letter.charCodeAt(0).toString(16)})`)
  .join('')

/** A route pattern's parameter, such as `/groups/:id` or `/groups/$token`, which names no invite: tokens are base64url. */
const ROUTE_PATTERN = '(?![:$]|%(?:25){0,2}24)'

const PRIVATE_URL_PART = new RegExp(
  [0, 1, 2]
    .flatMap((depth) => {
      const slash = delimiter(depth, '/', '2F')
      const paths = PRIVATE_URL_PATHS.map((path) => path.replace('/', slash)).join('|')
      return [
        `(${delimiter(depth, '[?&#]', '3F|26|23')}(?:${PRIVATE_URL_PARAMS.join('|')})${delimiter(depth, '=', '3D')})${paramValue(depth, '&#', '26|23')}`,
        // The public sample tournament's address names no invite.
        `(${slash}(?:${paths})${slash})${ROUTE_PATTERN}(?!(?<=tournaments${slash})${SAMPLE}(?!${SEGMENT}))${SEGMENT}`,
      ]
    })
    .join('|'),
  'gi',
)

/** Keeps what each alternative captured, the one group that matched, which comes before the offset and the text. */
const keepCaptured = (_match: string, ...groups: unknown[]) => `${groups.find((group) => typeof group === 'string')}<MASKED>`

/** Masks the secrets of every address in `text`: the private parameters, which the SDK masks in event URLs, and invites in the path. */
function maskPrivateUrlParts(text: string) {
  return text.replace(PRIVATE_URL_PART, keepCaptured)
}

function maskJson<T>(value: T): T {
  const json = JSON.stringify(value)
  const masked = maskPrivateUrlParts(json)
  return masked === json ? value : JSON.parse(masked)
}

/**
 * rrweb's records that stay uncompressed: the page address of each page view (meta), the SDK's navigation records
 * (custom), and replay's console output and network requests (plugin).
 */
const REPLAY_ADDRESS_EVENTS = new Set<unknown>([4, 5, 6])

/**
 * Heatmap points by page address. Two pages whose addresses mask alike, such as two groups', share the masked address,
 * which would keep only the last page's points once the JSON is read back, so their points are joined first.
 */
function maskHeatmapAddresses(data: unknown) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data
  const masked: Record<string, unknown> = {}
  for (const [address, points] of Object.entries(data)) {
    const key = maskPrivateUrlParts(address)
    const earlier = masked[key]
    masked[key] = Array.isArray(earlier) && Array.isArray(points) ? [...earlier, ...points] : points
  }
  return masked
}

/**
 * The SDK masks the private parameters of `$current_url` but not the referrer, which keeps the full address of the page
 * before on this site, an exception's stack, which a server error flattened for the browser can take from the page
 * address, an invite in a path, or the addresses replay records. Replay's page snapshots are left alone: they are large
 * and compressed.
 */
export const maskPrivateUrls: BeforeSendFn = (event) => {
  if (event.event !== '$snapshot') {
    const { $set, $set_once } = event
    const heatmap: unknown = event.properties.$heatmap_data
    const properties = heatmap === undefined ? event.properties : { ...event.properties, $heatmap_data: maskHeatmapAddresses(heatmap) }
    return { ...event, ...maskJson({ properties, $set, $set_once }) }
  }
  const data: unknown = event.properties.$snapshot_data
  if (!Array.isArray(data)) return event
  const $snapshot_data = data.map((entry: { type?: unknown }) => (REPLAY_ADDRESS_EVENTS.has(entry?.type) ? maskJson(entry) : entry))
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
  body: maskPrivateUrlParts(record.body),
  attributes: {
    ...Object.fromEntries(
      Object.entries(record.attributes ?? {}).map(([key, value]) => [key, typeof value === 'string' ? maskPrivateUrlParts(value) : value]),
    ),
    ...(typeof window === 'undefined' ? {} : { 'url.full': maskPrivateUrlParts(logPageAddress(window.location)) }),
  },
})

/**
 * The SDK drops a bot's events but not its log records, so a crawler that runs the page, such as Bingbot's renderer,
 * would send its console errors (often a hydration mismatch its own rendering causes) to logs with no event beside them.
 */
export const dropBotLogs = (record: CaptureLogOptions): CaptureLogOptions | null =>
  !posthog.config.opt_out_useragent_filter && posthog._is_bot() ? null : record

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
  // `false` keeps request and response headers and bodies out of replay even if the project setting turns payload capture on.
  session_recording: { maskAllInputs: true, recordHeaders: false, recordBody: false },
  before_send: [dropWhileImpersonating, dropUnactionableExceptions, maskPrivateUrls, browserEventContext],
  // Browser logs and metrics have always reported as `praetorium`, which saved log views and alerts filter on.
  logs: { ...POSTHOG_SERVICE, beforeSend: [dropBotLogs, maskLogUrls] },
  metrics: POSTHOG_SERVICE,
  loaded: (client) => {
    for (const [event, properties] of held.splice(0)) client.capture(event, properties)
  },
} satisfies Partial<PostHogConfig>

/** A battle's stream overlay, laid over someone's video for a whole game with nobody using it. */
export const STREAM_OVERLAY = /^\/battles\/[^/]+\/overlay\/?$/

/**
 * The application's options over the recipe's. A stream overlay stays open for a whole game with nobody using it, so
 * there is no session worth replaying. The native sign-in page's fragment carries what the provider answered, which
 * `maskPrivateUrls` masks only in part (`token` but not `id`), so the SDK drops fragments there.
 */
export function applicationPostHogOptions(pathname: string): Partial<PostHogConfig> {
  if (STREAM_OVERLAY.test(pathname)) return { ...POSTHOG_BROWSER_OPTIONS, disable_session_recording: true }
  if (NATIVE_AUTH.test(pathname)) return { ...POSTHOG_BROWSER_OPTIONS, disable_capture_url_hashes: true }
  return POSTHOG_BROWSER_OPTIONS
}
