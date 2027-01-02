import { afterEach, describe, expect, it } from 'vitest'
import { resetPreparedPlayIntegrity } from './verifiedAuth'
import { runVerifiedSignIn, type VerifiedSignInShell } from './verifiedSignIn'

const code = 'c'.repeat(43)
const started = { url: 'https://accounts.example/authorize', id: 'i'.repeat(32), token: 't'.repeat(43) }
const answers = (status: number) => async (path: string) =>
  path.endsWith('/nonce') ? Response.json({ nonce: 'n'.repeat(43), cloudProjectNumber: '42' }) : Response.json(started, { status })

/** Runs a sign-in on an Android phone and returns everything the shell was asked to do. */
async function run(
  options: {
    post?: (path: string) => Promise<Response>
    integrity?: () => Promise<string>
    open?: () => Promise<string | null>
    action?: 'link' | 'sign-in'
    /** What throws in the shell itself, as `injectJavaScript` can when the web view is gone. */
    broken?: 'collect' | 'page'
  } = {},
) {
  const seen = { page: [] as unknown[], alerts: [] as string[][], collected: [] as unknown[], exceptions: 0 }
  const shell: VerifiedSignInShell = {
    device: {
      platform: 'android',
      randomBytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
      sha256: async (data) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data))),
      post: options.post ?? answers(200),
      playIntegrity: { prepare: async () => {}, request: options.integrity ?? (async () => 'token') },
    },
    open: options.open ?? (async () => `https://praetorium.gg/native-auth/return?code=${code}`),
    collect: (callback) => {
      if (options.broken === 'collect') throw new Error('no web view')
      seen.collected.push(callback)
    },
    tellPage: (ending) => {
      if (options.broken === 'page') throw new Error('no web view')
      seen.page.push(ending)
    },
    alert: (title, message) => seen.alerts.push([title, message]),
    captureException: () => (seen.exceptions += 1),
  }
  await runVerifiedSignIn({ action: options.action ?? 'sign-in', provider: 'google', next: '/rosters', requestSignUp: false }, shell)
  return seen
}

const integrityError = (name: string) => () => Promise.reject(Object.assign(new Error('private detail'), { code: name }))

describe('a verified sign-in in the shell', () => {
  afterEach(() => resetPreparedPlayIntegrity())

  it('collects the answer and tells nobody it failed', async () => {
    const seen = await run()
    expect(seen).toMatchObject({ page: [], alerts: [], exceptions: 0 })
    expect(seen.collected).toEqual([expect.objectContaining({ kind: 'success', id: started.id, token: started.token, code })])
  })

  it.each<[string, Parameters<typeof run>[0], Record<string, string>, string]>([
    ['the server refuses the app', { post: answers(403) }, { reason: 'app_refused' }, 'This app could not be verified'],
    ['the server cannot check it', { post: answers(503) }, { reason: 'app_check_unavailable' }, 'Could not check this app'],
    ['the rate limit is spent', { post: answers(429) }, { reason: 'app_check_unavailable' }, 'Could not check this app'],
    ['the nonce ran out or the proof was unreadable', { post: answers(409) }, { reason: 'app_check_failed' }, 'Could not open sign-in'],
    ['the server rejects the request itself', { post: answers(400) }, { reason: 'app_check_failed' }, 'Could not open sign-in'],
    [
      'no answer comes back',
      { post: () => Promise.reject(new TypeError('Network request failed')) },
      { reason: 'network' },
      'No connection',
    ],
    [
      'the phone reaches no network for its proof',
      { integrity: integrityError('ERR_APP_INTEGRITY_NETWORK_ERROR') },
      { reason: 'network', code: 'network_error' },
      'No connection',
    ],
    [
      'Google is down on the phone',
      { integrity: integrityError('ERR_APP_INTEGRITY_GOOGLE_SERVER_UNAVAILABLE') },
      { reason: 'app_check_unavailable', code: 'google_server_unavailable' },
      'Could not check this app',
    ],
    [
      'the Play Store is outdated',
      { integrity: integrityError('ERR_APP_INTEGRITY_PLAY_STORE_OUTDATED') },
      { reason: 'app_check_failed', code: 'play_store_outdated' },
      'Could not open sign-in',
    ],
    [
      'the project number is wrong',
      { integrity: integrityError('ERR_APP_INTEGRITY_INVALID_PROJECT_NUMBER') },
      { reason: 'app_check_failed', code: 'invalid_project_number' },
      'Could not open sign-in',
    ],
    [
      'the check is not available, which can be our own Play Console',
      { integrity: integrityError('ERR_APP_INTEGRITY_API_NOT_AVAILABLE') },
      { reason: 'app_check_failed', code: 'api_not_available' },
      'Could not open sign-in',
    ],
    ['the phone fails without a code', { integrity: integrityError('E_OTHER') }, { reason: 'app_check_failed' }, 'Could not open sign-in'],
    [
      'the browser will not open after the proof passed',
      { open: () => Promise.reject(new Error('Auth Tab is unavailable')) },
      { reason: 'browser_failed' },
      'Could not open sign-in',
    ],
    [
      'the provider refuses',
      { open: async () => 'https://praetorium.gg/native-auth/return?error=access_denied' },
      { reason: 'provider_refused' },
      'Sign-in did not finish',
    ],
  ])('tells the page and the player when %s', async (_case, options, ending, title) => {
    const seen = await run(options)
    expect(seen).toMatchObject({ page: [ending], collected: [], alerts: [[title, expect.any(String)]] })
    const reported = !['provider_refused', 'network'].includes(ending.reason!) && ending.code !== 'play_store_outdated'
    expect(seen.exceptions).toBe(reported ? 1 : 0)
  })

  it.each(['CANNOT_BIND_SERVICE', 'PLAY_STORE_NOT_FOUND', 'PLAY_STORE_OUTDATED'])(
    'sends a player to the Play Store for %s without reporting an error',
    async (name) => {
      const seen = await run({ integrity: integrityError(`ERR_APP_INTEGRITY_${name}`) })
      expect(seen).toMatchObject({ page: [{ reason: 'app_check_failed', code: name.toLowerCase() }], exceptions: 0 })
      expect(seen.alerts[0]![1]).toContain('Update the Play Store')
    },
  )

  it('tells the page and the player when the answer cannot be collected', async () => {
    const alerts = [['Sign-in did not finish', expect.any(String)]]
    expect(await run({ broken: 'collect' })).toEqual({ page: [{ reason: 'collect_failed' }], alerts, collected: [], exceptions: 1 })
  })

  it('still tells the player when the page cannot be told', async () => {
    const alerts = [['This app could not be verified', expect.any(String)]]
    expect(await run({ post: answers(403), broken: 'page' })).toEqual({ page: [], alerts, collected: [], exceptions: 2 })
  })

  it('says nothing to a player who closed the browser, and tells the page', async () => {
    expect(await run({ open: async () => null })).toEqual({ page: [{ reason: 'cancelled' }], alerts: [], collected: [], exceptions: 0 })
  })

  it('offers the password after a refusal without blaming the connection, and never when linking', async () => {
    const [[, refused] = []] = (await run({ post: answers(403) })).alerts
    const [[, unavailable] = []] = (await run({ post: answers(503) })).alerts
    const [[, linking] = []] = (await run({ post: answers(403), action: 'link' })).alerts
    const [[, unavailableLinking] = []] = (await run({ post: answers(503), action: 'link' })).alerts
    expect([refused, unavailable].map((text) => text!.includes('email and password'))).toEqual([true, true])
    expect(refused).not.toContain('Check your connection')
    // Linking happens signed in, where a password signs nobody in.
    expect([linking, unavailableLinking].map((text) => [text!.includes('password'), text!.includes('praetorium.gg')])).toEqual([
      [false, true],
      [false, true],
    ])
  })
})
