import type { PostHog } from 'posthog-js'
import { afterEach, expect, it, vi } from 'vitest'

const client = vi.hoisted(() => ({ __loaded: false, capture: vi.fn(), config: {}, _is_bot: vi.fn(() => false) }))
vi.mock('posthog-js', () => ({ posthog: client }))

import {
  POSTHOG_BROWSER_OPTIONS,
  applicationPostHogOptions,
  browserEventContext,
  captureWhenLoaded,
  dropBotLogs,
  dropUnactionableExceptions,
  dropWhileImpersonating,
  maskLogUrls,
  maskPrivateUrls,
  setImpersonating,
  telemetryFeature,
} from './posthog'

afterEach(() => {
  setImpersonating(false)
  vi.unstubAllGlobals()
  POSTHOG_BROWSER_OPTIONS.loaded(client as unknown as PostHog)
  client.__loaded = false
  client.capture.mockReset()
})

it.each([
  ['/', 'home'],
  ['/rosters', 'rosters'],
  ['/rosters/private-roster/edit', 'rosters'],
  ['/battles/private-battle', 'battles'],
  ['/leagues/private-tournament', 'tournaments'],
  ['/tournaments/private-tournament', 'tournaments'],
  ['/factions/source/datasheets/unit', 'factions'],
  ['/rules/book/section', 'rules'],
  ['/missions/pack/matchups/first/second', 'missions'],
  ['/mission-packs/pack', 'missions'],
  ['/force-dispositions/disposition', 'force-dispositions'],
  ['/simulator', 'simulator'],
  ['/docs/compare-loadouts', 'docs'],
  ['/friends', 'friends'],
  ['/invite/private-invite', 'friends'],
  ['/users/private-user', 'players'],
  ['/leaderboard', 'players'],
  ['/apps', 'apps'],
  ['/status', 'status'],
  ['/sign-in', 'account'],
  ['/profile', 'account'],
  ['/reset-password', 'account'],
  ['/admin', 'admin'],
  ['/groups/private-group', 'groups'],
  ['/whats-new', 'whats-new'],
  ['/mission-matchups/pack/first/second', 'missions'],
  ['/data-updates/source', 'data-updates'],
  ['/support', 'support'],
  ['/privacy', 'legal'],
  ['/unknown/private-value', 'other'],
  ['/toString', 'other'],
])('groups %s into the bounded %s feature', (path, feature) => {
  expect(telemetryFeature(path)).toBe(feature)
})

const event = (properties: Record<string, unknown> = {}) => ({ uuid: 'event', event: '$pageview', properties })

it.each([
  ['/leaderboard', 'leaderboard'],
  ['/users/synthetic-player', 'player-profile'],
  ['/factions', 'faction-index'],
  ['/factions/book/rules/current/datasheets/synthetic-unit', 'datasheet'],
  ['/factions/book/reference/detachments/synthetic-detachment', 'detachment'],
  ['/rules/book/synthetic-section', 'rules-section'],
  ['/rules/book', 'rules-document'],
  ['/missions/pack', 'mission-pack'],
  ['/missions/pack/secondaries/synthetic-card', 'secondary-mission'],
  ['/missions/pack/matchups/synthetic-a/synthetic-b', 'mission-matchup'],
  ['/docs/synthetic-guide', 'guide'],
  ['/force-dispositions/synthetic-disposition', 'force-disposition'],
  ['/data-updates/synthetic-update', 'data-update'],
])('identifies the read-only feature at %s with a bounded page kind', (pathname, pageKind) => {
  vi.stubGlobal('window', { location: { pathname: '/' } })
  expect(browserEventContext(event({ $pathname: pathname }))?.properties.page_kind).toBe(pageKind)
})

it('does not count the bare users path as a profile view', () => {
  vi.stubGlobal('window', { location: { pathname: '/users' } })
  expect(browserEventContext(event())?.properties).not.toHaveProperty('page_kind')
})

it('masks player input carried in search, comparison and simulator addresses', () => {
  const search = 'https://praetorium.gg/rosters?q=synthetic%26private&folder=private-folder&view=discover'
  const compare = 'https://praetorium.gg/rosters/synthetic-roster?compare=private-roster'
  const simulator = 'https://praetorium.gg/simulator?s=synthetic-matchup&from=datasheet'
  const pageview = {
    ...event({ $current_url: simulator, $referrer: search }),
    $set_once: { $initial_current_url: compare },
  }
  expect(maskPrivateUrls(pageview)).toEqual({
    ...event({
      $current_url: 'https://praetorium.gg/simulator?s=<MASKED>&from=datasheet',
      $referrer: 'https://praetorium.gg/rosters?q=<MASKED>&folder=<MASKED>&view=discover',
    }),
    $set_once: { $initial_current_url: 'https://praetorium.gg/rosters/synthetic-roster?compare=<MASKED>' },
  })
})

it('masks roster import contents and names in an address fragment', () => {
  const importUrl = 'https://praetorium.gg/rosters/import#d=synthetic-roster&code=synthetic-exchange&listname=synthetic-name'
  expect(maskPrivateUrls(event({ $current_url: importUrl }))?.properties.$current_url).toBe(
    'https://praetorium.gg/rosters/import#d=<MASKED>&code=<MASKED>&listname=<MASKED>',
  )
})

it('adds only bounded context to an existing browser event', () => {
  vi.stubGlobal('window', { location: { pathname: '/battles/private-token' } })
  expect(browserEventContext(event({ round: 2 }))?.properties).toEqual({ round: 2, feature: 'battles', surface: 'web' })
})

it('uses the captured page for a pageleave after navigation', () => {
  vi.stubGlobal('window', { location: { pathname: '/rosters' } })
  expect(
    browserEventContext({
      ...event({ $pathname: '/battles/private-token', $current_url: 'https://praetorium.gg/rosters' }),
      event: '$pageleave',
    })?.properties.feature,
  ).toBe('battles')
})

it('attributes delayed web vitals to the measured page after navigation', () => {
  vi.stubGlobal('window', { location: { pathname: '/rosters' } })
  const properties = { $pathname: '/rosters', $current_url: 'https://praetorium.gg/', $web_vitals_LCP_value: 2800 }
  expect(browserEventContext({ ...event(properties), event: '$web_vitals' })?.properties).toEqual({
    ...properties,
    feature: 'home',
    surface: 'web',
  })
})

it.each([undefined, 42, 'not-a-url'])('keeps captured context when the web-vital URL is %s', (url) => {
  vi.stubGlobal('window', { location: { pathname: '/rosters' } })
  expect(
    browserEventContext({ ...event({ $pathname: '/battles/private-token', $current_url: url }), event: '$web_vitals' })?.properties.feature,
  ).toBe('battles')
})

it('identifies a native WebView without capturing bridge contents', () => {
  vi.stubGlobal('window', { location: { pathname: '/rosters' }, PraetoriumNative: { bridgeVersion: 3 } })
  expect(browserEventContext(event())?.properties).toEqual({ feature: 'rosters', surface: 'native' })
})

it('names the app update a native page runs in', () => {
  const update = { app_update: '01a2ae11-4191-761d-a6a9-e6028daf57d2', app_update_at: '2026-12-25T16:38:00.000Z' }
  vi.stubGlobal('window', { location: { pathname: '/rosters' }, PraetoriumNative: { bridgeVersion: 3, update } })
  expect(browserEventContext(event())?.properties).toEqual({ feature: 'rosters', surface: 'native', ...update })
})

it('leaves server rendering alone', () => {
  expect(browserEventContext(event())).toEqual(event())
})

it('installs filtering and context on the SDK send boundary', () => {
  expect(POSTHOG_BROWSER_OPTIONS.before_send).toEqual([
    dropWhileImpersonating,
    dropUnactionableExceptions,
    maskPrivateUrls,
    browserEventContext,
  ])
  expect(POSTHOG_BROWSER_OPTIONS.logs).toMatchObject({ serviceName: 'praetorium', beforeSend: [dropBotLogs, maskLogUrls] })
})

it("drops a crawler's console errors, whose events the SDK already drops", () => {
  const record = { body: 'Minified React error #418', level: 'error' as const }
  expect(dropBotLogs(record)).toBe(record)
  client._is_bot.mockReturnValueOnce(true)
  expect(dropBotLogs(record)).toBeNull()
})

const consentUrl =
  'https://praetorium.gg/mcp-consent?response_type=code&state=synthetic-state&code_challenge=synthetic-challenge&sig=synthetic-sig'
const maskedConsentUrl = 'https://praetorium.gg/mcp-consent?response_type=code&state=<MASKED>&code_challenge=<MASKED>&sig=<MASKED>'

it('masks consent request parameters in a captured console error', () => {
  vi.stubGlobal('window', { location: { href: consentUrl } })
  const stack = `Error: This authorization request has expired.\n    at ${consentUrl}`
  const record = maskLogUrls({
    body: JSON.stringify({ name: 'Error', message: 'This authorization request has expired.', stack }),
    level: 'error',
    attributes: { stack, 'log.source': 'console.error' },
  })
  expect(record).toEqual({
    body: JSON.stringify({
      name: 'Error',
      message: 'This authorization request has expired.',
      stack: `Error: This authorization request has expired.\n    at ${maskedConsentUrl}`,
    }),
    level: 'error',
    attributes: {
      stack: `Error: This authorization request has expired.\n    at ${maskedConsentUrl}`,
      'log.source': 'console.error',
      'url.full': maskedConsentUrl,
    },
  })
})

it('masks consent request parameters in exception stack frames', () => {
  const frames = [{ filename: consentUrl, lineno: 1 }]
  const error = { ...event({ $exception_list: [{ type: 'Error', value: 'Failed', stacktrace: { frames } }] }), event: '$exception' }
  expect(maskPrivateUrls(error)?.properties.$exception_list).toEqual([
    { type: 'Error', value: 'Failed', stacktrace: { frames: [{ filename: maskedConsentUrl, lineno: 1 }] } },
  ])
})

it('masks consent request parameters in the referrer of the page that follows sign-in', () => {
  const signIn = consentUrl.replace('/mcp-consent', '/sign-in')
  const pageview = { ...event({ $referrer: signIn }), $set_once: { $initial_referrer: signIn } }
  expect(maskPrivateUrls(pageview)).toEqual({
    ...event({ $referrer: maskedConsentUrl.replace('/mcp-consent', '/sign-in') }),
    $set_once: { $initial_referrer: maskedConsentUrl.replace('/mcp-consent', '/sign-in') },
  })
})

it('masks the session an app link request carries in its fragment', () => {
  const linkStart = 'https://praetorium.gg/native-auth?action=link&bridge=3#session=synthetic-session'
  expect(maskPrivateUrls(event({ $current_url: linkStart }))).toEqual(
    event({ $current_url: 'https://praetorium.gg/native-auth?action=link&bridge=3#session=<MASKED>' }),
  )
})

it('keeps the address fragment out of everything captured on the native sign-in page, replay included', () => {
  expect(applicationPostHogOptions('/native-auth')).toMatchObject({ disable_capture_url_hashes: true })
  expect(applicationPostHogOptions('/docs/compare-loadouts')).not.toHaveProperty('disable_capture_url_hashes')
})

it('leaves the fragment out of a log record captured on the native sign-in page, and keeps it elsewhere', () => {
  const answer = 'https://praetorium.gg/native-auth?action=link&bridge=3&complete=true#id=synthetic-id&token=synthetic-token'
  vi.stubGlobal('window', { location: new URL(answer) })
  expect(maskLogUrls({ body: 'Failed', level: 'error' }).attributes?.['url.full']).toBe(
    'https://praetorium.gg/native-auth?action=link&bridge=3&complete=true',
  )
  vi.stubGlobal('window', { location: new URL('https://praetorium.gg/docs/compare-loadouts#weapons') })
  expect(maskLogUrls({ body: 'Failed', level: 'error' }).attributes?.['url.full']).toBe(
    'https://praetorium.gg/docs/compare-loadouts#weapons',
  )
})

it('masks consent request parameters in the console and network records of a replay', () => {
  const page = { type: 2, data: { href: consentUrl } }
  const consoleError = { type: 6, data: { plugin: 'rrweb/console@1', payload: { level: 'error', trace: [consentUrl] } } }
  const navigation = { type: 6, data: { plugin: 'rrweb/network@1', payload: { requests: [{ name: consentUrl }] } } }
  const snapshot = { ...event({ $snapshot_data: [page, consoleError, navigation] }), event: '$snapshot' }
  expect(maskPrivateUrls(snapshot)?.properties.$snapshot_data).toEqual([
    page,
    { type: 6, data: { plugin: 'rrweb/console@1', payload: { level: 'error', trace: [maskedConsentUrl] } } },
    { type: 6, data: { plugin: 'rrweb/network@1', payload: { requests: [{ name: maskedConsentUrl }] } } },
  ])
})

const invite = 'https://praetorium.gg/invite/synthetic-invite'
const maskedInvite = 'https://praetorium.gg/invite/<MASKED>'
const signInFromInvite = 'https://praetorium.gg/sign-in?next=%2Finvite%2Fsynthetic-invite&join=true'
const maskedSignInFromInvite = 'https://praetorium.gg/sign-in?next=%2Finvite%2F<MASKED>&join=true'

it('masks a friend invite in the page address, its path and the referrer of the page after it', () => {
  const pageview = {
    ...event({ $current_url: invite, $pathname: '/invite/synthetic-invite', $referrer: invite }),
    $set_once: { $initial_current_url: invite, $initial_pathname: '/invite/synthetic-invite' },
  }
  expect(maskPrivateUrls(pageview)).toEqual({
    ...event({ $current_url: maskedInvite, $pathname: '/invite/<MASKED>', $referrer: maskedInvite }),
    $set_once: { $initial_current_url: maskedInvite, $initial_pathname: '/invite/<MASKED>' },
  })
})

it('masks a friend invite the sign-in and native sign-in pages carry in their next address', () => {
  const nativeAuth = 'https://praetorium.gg/native-auth?action=sign-in&bridge=3&next=%2Finvite%2Fsynthetic-invite&provider=google'
  expect(maskPrivateUrls(event({ $current_url: signInFromInvite, $referrer: nativeAuth }))).toEqual(
    event({
      $current_url: maskedSignInFromInvite,
      $referrer: 'https://praetorium.gg/native-auth?action=sign-in&bridge=3&next=%2Finvite%2F<MASKED>&provider=google',
    }),
  )
})

it('masks consent request parameters inside the next address of the sign-in page, escaped delimiters included', () => {
  const consent = '/mcp-consent?response_type=code&state=%23synthetic%26state&sig=synthetic-sig'
  const signIn = `https://praetorium.gg/sign-in?next=${encodeURIComponent(consent)}`
  expect(maskPrivateUrls(event({ $current_url: signIn }))?.properties.$current_url).toBe(
    'https://praetorium.gg/sign-in?next=%2Fmcp-consent%3Fresponse_type%3Dcode%26state%3D<MASKED>%26sig%3D<MASKED>',
  )
})

it('masks consent request parameters in a next address that another next carries', () => {
  const signIn =
    'https://praetorium.gg/sign-in?next=%2Fsign-in%3Fnext%3D%252Fmcp-consent%253Fresponse_type%253Dcode%2526state%253Dsynthetic-state%2526sig%253Dsynthetic-sig'
  expect(maskPrivateUrls(event({ $current_url: signIn }))?.properties.$current_url).toBe(
    'https://praetorium.gg/sign-in?next=%2Fsign-in%3Fnext%3D%252Fmcp-consent%253Fresponse_type%253Dcode%2526state%253D<MASKED>%2526sig%253D<MASKED>',
  )
})

it('masks a whole parameter whose value holds an escaped delimiter, and keeps the next parameter', () => {
  const consent = 'https://praetorium.gg/mcp-consent?state=%23synthetic%26state&response_type=code'
  expect(maskPrivateUrls(event({ $referrer: consent }))?.properties.$referrer).toBe(
    'https://praetorium.gg/mcp-consent?state=<MASKED>&response_type=code',
  )
})

it.each([
  ['https://praetorium.gg/battles/join/synthetic-invite?side=1', 'https://praetorium.gg/battles/join/<MASKED>?side=1'],
  ['https://praetorium.gg/groups/synthetic-group/games/synthetic-game', 'https://praetorium.gg/groups/<MASKED>/games/synthetic-game'],
  ['https://praetorium.gg/friends/synthetic-account', 'https://praetorium.gg/friends/<MASKED>'],
  ['https://praetorium.gg/leagues/synthetic-group', 'https://praetorium.gg/leagues/<MASKED>'],
  ['https://praetorium.gg/clubs/synthetic-group', 'https://praetorium.gg/clubs/<MASKED>'],
  ['https://praetorium.gg/tournaments/synthetic-event?view=list', 'https://praetorium.gg/tournaments/<MASKED>?view=list'],
  ['https://praetorium.gg/invite/%73ynthetic-invite', 'https://praetorium.gg/invite/<MASKED>'],
  ['https://praetorium.gg/sign-in?next=/invite%2Fsynthetic-invite', 'https://praetorium.gg/sign-in?next=/invite%2F<MASKED>'],
  [
    'https://praetorium.gg/sign-in?next=/battles/join/synthetic-invite%3Fside%3D1',
    'https://praetorium.gg/sign-in?next=/battles/join/<MASKED>%3Fside%3D1',
  ],
  ['https://praetorium.gg/invite/sample', 'https://praetorium.gg/invite/<MASKED>'],
  ['https://pr-12.praetorium.gg/groups/synthetic-group', 'https://pr-12.praetorium.gg/groups/<MASKED>'],
  ['http://127.0.0.1:3000/invite/synthetic-invite', 'http://127.0.0.1:3000/invite/<MASKED>'],
  [
    'https://praetorium.gg/rosters/list?sealedEvent=synthetic-group&event=synthetic-event',
    'https://praetorium.gg/rosters/list?sealedEvent=<MASKED>&event=<MASKED>',
  ],
  [
    'https://praetorium.gg/sign-in?next=%2Fsign-in%3Fnext%3D%252Finvite%252Fsynthetic-invite%26join%3Dtrue',
    'https://praetorium.gg/sign-in?next=%2Fsign-in%3Fnext%3D%252Finvite%252F<MASKED>%26join%3Dtrue',
  ],
])('masks the invite in %s', (address, masked) => {
  expect(maskPrivateUrls(event({ $current_url: address }))?.properties.$current_url).toBe(masked)
})

it.each(['/groups/:id', '/tournaments/$token', 'https://praetorium.gg/@tanstack-start/styles.css?routes=__root__%2C%2Fgroups%2F%24token'])(
  'keeps the route pattern %s',
  (pattern) => {
    expect(maskPrivateUrls(event({ path: pattern }))?.properties.path).toBe(pattern)
  },
)

it('keeps the heatmap points of two pages whose addresses mask alike', () => {
  const point = (x: number) => ({ x, y: x, target_fixed: false, type: 'click' })
  const heatmap = {
    ...event({
      $heatmap_data: {
        'https://praetorium.gg/groups/first-group': [point(1)],
        'https://praetorium.gg/groups/second-group': [point(2), point(3)],
        'https://praetorium.gg/docs': [point(4)],
      },
    }),
    event: '$$heatmap',
  }
  expect(maskPrivateUrls(heatmap)?.properties.$heatmap_data).toEqual({
    'https://praetorium.gg/groups/<MASKED>': [point(1), point(2), point(3)],
    'https://praetorium.gg/docs': [point(4)],
  })
})

it('masks a friend invite in the page addresses and navigation records of a replay', () => {
  const meta = { type: 4, data: { href: signInFromInvite, width: 390, height: 844 }, timestamp: 1 }
  const pageview = { type: 5, data: { tag: '$pageview', payload: { href: invite } }, timestamp: 2 }
  const snapshot = { ...event({ $snapshot_data: [meta, pageview] }), event: '$snapshot' }
  expect(maskPrivateUrls(snapshot)?.properties.$snapshot_data).toEqual([
    { type: 4, data: { href: maskedSignInFromInvite, width: 390, height: 844 }, timestamp: 1 },
    { type: 5, data: { tag: '$pageview', payload: { href: maskedInvite } }, timestamp: 2 },
  ])
})

it('masks the arguments a server function read sends in its query, in the network records of a replay', () => {
  // The address TanStack Start fetched for the friend invite read in a local run, with its token replaced.
  const read = (payload: string) =>
    `https://praetorium.gg/_serverFn/eyJmaWxlIjoiL3NyYy9zZXJ2ZXIvZnVuY3Rpb25zL2FjY291bnRzLnRzP3Rzcy1zZXJ2ZXJmbi1zcGxpdCIsImV4cG9ydCI6ImZyaWVuZEludml0ZV9jcmVhdGVTZXJ2ZXJGbl9oYW5kbGVyIn0?payload=${payload}`
  const args =
    '%7B%22t%22%3A%7B%22t%22%3A10%2C%22i%22%3A0%2C%22p%22%3A%7B%22k%22%3A%5B%22data%22%5D%2C%22v%22%3A%5B%7B%22t%22%3A10%2C%22i%22%3A1%2C%22p%22%3A%7B%22k%22%3A%5B%22token%22%5D%2C%22v%22%3A%5B%7B%22t%22%3A1%2C%22s%22%3A%22synthetic-invite%22%7D%5D%7D%2C%22o%22%3A0%7D%5D%7D%2C%22o%22%3A0%7D%2C%22f%22%3A127%2C%22m%22%3A%5B%5D%7D'
  // The fields the recorder emitted for that read, its timings included.
  const record = (name: string) => ({
    type: 6,
    data: {
      plugin: 'rrweb/network@1',
      payload: {
        requests: [
          {
            name,
            entryType: 'resource',
            initiatorType: 'fetch',
            startTime: 7179,
            duration: 9.5,
            responseStatus: 200,
            endTime: 7189,
            timeOrigin: 1796391257338,
            timestamp: 1796391264517,
          },
        ],
      },
    },
    timestamp: 1796391264529,
  })
  const snapshot = { ...event({ $snapshot_data: [record(read(args))] }), event: '$snapshot' }
  expect(maskPrivateUrls(snapshot)?.properties.$snapshot_data).toEqual([record(read('<MASKED>'))])
})

it('masks a friend invite that a captured console error quotes, and the address of its page', () => {
  vi.stubGlobal('window', { location: new URL(signInFromInvite) })
  const record = maskLogUrls({ body: `Failed to load ${invite}`, level: 'error', attributes: { stack: `Error: Failed\n    at ${invite}` } })
  expect(record).toEqual({
    body: `Failed to load ${maskedInvite}`,
    level: 'error',
    attributes: { stack: `Error: Failed\n    at ${maskedInvite}`, 'url.full': maskedSignInFromInvite },
  })
})

const exception = (value: string) => ({ ...event({ $exception_list: [{ type: 'Error', value }] }), event: '$exception' })

it.each([
  'Script error.',
  'ResizeObserver loop completed with undelivered notifications.',
  'Non-Error promise rejection captured with value: Object Not Found Matching Id:4, MethodName:update, ParamCount:4',
  'Transition was aborted because of invalid state',
  'InvalidStateError: Transition was aborted because of invalid state',
  'InvalidStateError: Transition was aborted because of invalid state: Document hidden',
  'InvalidStateError: Transition was aborted because of invalid state: Viewport size changed',
  'Skipping view transition because viewport size changed',
  'InvalidStateError: Skipping view transition because viewport size changed.',
  'InvalidStateError: Skipping view transition because document visibility state has become hidden.',
  'InvalidStateError: View transition was skipped because document visibility state is hidden.',
  'InvalidStateError: Skipped ViewTransition due to document being hidden',
  'AbortError: Transition was skipped. New ViewTransition started',
  'AbortError: Old view transition aborted by new view transition.',
])('drops the unactionable browser exception %s', (value) => {
  expect(dropUnactionableExceptions(exception(value))).toBeNull()
})

it.each([
  "Script error in loadout: Cannot read properties of undefined (reading 'flatMap')",
  'InvalidStateError: Failed to execute startViewTransition',
  'AbortError: signal is aborted without reason',
])('keeps an exception that names a fault in the page: %s', (value) => {
  const error = exception(value)
  expect(dropUnactionableExceptions(error)).toBe(error)
})

it('captures at once when the SDK has loaded', () => {
  client.__loaded = true
  captureWhenLoaded('page_not_found', { path: '/:id' })
  expect(client.capture).toHaveBeenCalledWith('page_not_found', { path: '/:id' })
})

it('holds a capture made before the SDK loads', () => {
  captureWhenLoaded('page_not_found', { path: '/:id' })
  expect(client.capture).not.toHaveBeenCalled()
})

it('sends a held capture once when the SDK loads', () => {
  captureWhenLoaded('page_not_found', { path: '/:id' })
  POSTHOG_BROWSER_OPTIONS.loaded(client as unknown as PostHog)
  POSTHOG_BROWSER_OPTIONS.loaded(client as unknown as PostHog)
  expect(client.capture.mock.calls).toEqual([['page_not_found', { path: '/:id' }]])
})

it('drops what an admin does while viewing as a player', () => {
  setImpersonating(true)
  expect(dropWhileImpersonating(event())).toBeNull()
})

it('keeps the admin ending an impersonation', () => {
  setImpersonating(true)
  const stopped = { ...event(), event: 'admin_impersonation_stopped' }
  expect(dropWhileImpersonating(stopped)).toBe(stopped)
})
