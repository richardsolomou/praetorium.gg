import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createLocalJWKSet, exportJWK, generateKeyPair, jwtVerify, SignJWT } from 'jose'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { APIError, createEmailVerificationToken } from 'better-auth/api'
import { account, deletedUser, session, twoFactor, user } from '../db/authSchema'
import { mcpClientUse, oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from '../db/oauthSchema'
import { AccountRepository } from './accountRepository'
import type { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { createAuth } from './auth'
import { answerAuthPost, INTEGRITY_TOKEN_MAX } from './authPostRequest'
import type { NativeAttestation } from './nativeAttestation'
import { verifiedNativeAuthClientData, type NativeAuthPlatform } from '../contracts/nativeAuth'
import { freshDatabase } from '../db/testDatabase'
import { MCP_CONSENT_REFUSALS } from '../shared/mcpConsent'
import { consentClientName, validConsentQuery } from './mcpConsent'

const secret = 'praetorium-auth-integration-secret'
let local: Awaited<ReturnType<typeof freshDatabase>>

beforeAll(async () => {
  local = await freshDatabase()
})

afterAll(() => local?.close())

const standingAccessEnded: string[] = []

type AuthEvent = { userId: string; event: string; properties: Record<string, unknown> }
function authFor(
  environment: NodeJS.ProcessEnv,
  deleted: string[] = [],
  events?: AuthEvent[],
  storeSocialAvatar: (url: string) => Promise<string | null> = async () => null,
  nativeAttestation?: NativeAttestation,
) {
  return createAuth(local.database, secret, {
    environment,
    nativeAttestation,
    captureAuthentication: async (userId, event, properties) => {
      events?.push({ userId, event, properties })
    },
    captureMcpConnection: async (userId, event, properties) => {
      events?.push({ userId, event, properties })
    },
    captureOAuthStateMissing: async (answered) => {
      events?.push({ userId: '', event: 'oauth_callback_state_missing', properties: { answered } })
    },
    captureNativeSignIn: async (properties) => {
      events?.push({ userId: '', event: 'native_sign_in_progressed', properties })
    },
    deleteUserData: async (userId) => {
      deleted.push(userId)
    },
    endStandingAccess: async (userId) => {
      standingAccessEnded.push(userId)
    },
    storeSocialAvatar,
    updateProfile: async (data) => ({ ok: true, data }),
  })
}

it('signs up, creates an ordinary account, and signs out', async () => {
  const auth = authFor({ APP_URL: 'https://praetorium.gg', AUTH_RATE_LIMIT: 'off' })
  const created = await auth.api.signUpEmail({
    body: { email: 'admin@example.com', password: 'password1234', name: 'Admin' },
    returnHeaders: true,
  })
  const cookie = created.headers.get('set-cookie')?.split(';')[0]
  if (!cookie) throw new Error('Sign-up did not set a session cookie')
  const headers = new Headers({ cookie })
  const current = await auth.api.getSession({ headers })
  expect(current?.user.role).toBe('user')
  const discovery = await auth.handler(new Request('https://praetorium.gg/api/auth/.well-known/openid-configuration'))
  expect(await discovery.json()).toMatchObject({
    issuer: 'https://praetorium.gg/api/auth',
    jwks_uri: 'https://praetorium.gg/api/auth/jwks',
  })
  await auth.api.signOut({ headers })
  expect(await auth.api.getSession({ headers })).toBeNull()
})

it('discards email registration images before provider avatar storage', async () => {
  const store = vi.fn(async () => 'https://example.test/stored.png')
  const auth = authFor(testEnvironment, [], undefined, store)
  const created = await auth.api.signUpEmail({
    body: { email: 'image@example.test', name: 'Player', password: 'password1234', image: 'https://avatars.githubusercontent.com/u/1' },
  })
  expect({ stored: store.mock.calls.length, image: created.user.image }).toEqual({ stored: 0, image: null })
})

it('requires provider email verification for automatic account linking', async () => {
  const auth = authFor({ ...testEnvironment, DISCORD_CLIENT_ID: 'discord-client', DISCORD_CLIENT_SECRET: 'discord-secret' })
  const player = await signUpAs(auth, 'Discord player', 'user')
  await auth.markEmailVerified(player.user.id)
  let verified = false
  vi.stubGlobal('fetch', (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.pathname === '/api/oauth2/token') return Response.json({ access_token: 'test-token', token_type: 'bearer' })
    if (decodeURIComponent(url.pathname) === '/api/users/@me')
      return Response.json({ id: '101', username: 'Player', avatar: null, discriminator: '1', email: player.user.email, verified })
    throw new Error(`Unexpected OAuth request: ${url.pathname}`)
  })
  try {
    const destinations = []
    // A verified match links the identity. Subsequent sign-ins use that identity directly.
    for (verified of [false, true, false]) {
      const start = await auth.api.signInSocial({ body: { provider: 'discord', callbackURL: '/rosters' }, returnHeaders: true })
      const state = new URL(start.response.url!).searchParams.get('state')!
      const callback = await auth.handler(
        new Request(`https://praetorium.gg/api/auth/callback/discord?state=${encodeURIComponent(state)}&code=test-code`, {
          headers: { cookie: start.headers.get('set-cookie')!.split(';')[0]! },
        }),
      )
      const landing = new URL(callback.headers.get('location')!, testEnvironment.APP_URL)
      destinations.push(landing.searchParams.get('error') ?? landing.pathname)
    }
    expect(destinations).toEqual(['account_not_linked', '/rosters', '/rosters'])
  } finally {
    vi.unstubAllGlobals()
  }
})

it('counts a verification link only in a browser signed in to its account', async () => {
  const auth = authFor(testEnvironment)
  const created = await auth.api.signUpEmail({
    body: { email: `${randomUUID()}@example.com`, password: 'password1234', name: 'Unverified player' },
    returnHeaders: true,
  })
  const player = created.response.user
  const cookie = created.headers.get('set-cookie')!.split(';')[0]!
  const link = `https://praetorium.gg/api/auth/verify-email?token=${await createEmailVerificationToken(secret, player.email)}`
  const verified = async () =>
    (await local.database.select({ verified: user.emailVerified }).from(user).where(eq(user.id, player.id)))[0]!.verified
  const elsewhere = await auth.handler(new Request(link))
  const stranger = await verified()
  const other = await auth.api.signUpEmail({
    body: { email: `${randomUUID()}@example.com`, password: 'password1234', name: 'Mailbox owner' },
    returnHeaders: true,
  })
  const asAnother = await auth.handler(new Request(link, { headers: { cookie: other.headers.get('set-cookie')!.split(';')[0]! } }))
  const unblessed = await verified()
  const signedIn = await auth.handler(new Request(link, { headers: { cookie } }))
  expect([
    elsewhere.status,
    new URL(elsewhere.headers.get('location')!, link).pathname,
    stranger,
    asAnother.status,
    unblessed,
    signedIn.ok,
    await verified(),
  ]).toEqual([302, '/sign-in', false, 403, false, true, true])
})

/** A player with Discord linked, two-factor on and an app connected, after resetting their password from the emailed link. */
async function afterReset(auth: ReturnType<typeof authFor>, verified: boolean) {
  const { user: player } = await signUpAs(auth, 'Reset player', 'user')
  if (verified) await auth.markEmailVerified(player.id)
  const context = await auth.$context
  await context.internalAdapter.linkAccount({ providerId: 'discord', accountId: randomUUID(), userId: player.id })
  await local.database.insert(twoFactor).values({ id: randomUUID(), secret: 'secret', backupCodes: '[]', userId: player.id })
  const token = randomUUID()
  await context.internalAdapter.createVerificationValue({
    identifier: `reset-password:${token}`,
    value: player.id,
    expiresAt: new Date(Date.now() + 60_000),
  })
  await auth.api.resetPassword({ body: { newPassword: 'another-password', token } })
  const [row] = await local.database.select({ verified: user.emailVerified }).from(user).where(eq(user.id, player.id))
  const ways = await local.database.select({ provider: account.providerId }).from(account).where(eq(account.userId, player.id))
  const secondFactors = await local.database.select({ id: twoFactor.id }).from(twoFactor).where(eq(twoFactor.userId, player.id))
  return {
    verified: row!.verified,
    ways: ways.map((way) => way.provider).toSorted(),
    secondFactors: secondFactors.length,
    standingAccessEnded: standingAccessEnded.includes(player.id),
  }
}

it('removes every other way into an unverified account when its password is reset', async () => {
  expect(await afterReset(authFor(testEnvironment), false)).toEqual({
    verified: true,
    ways: ['credential'],
    secondFactors: 0,
    standingAccessEnded: true,
  })
})

it('keeps a verified account’s other ways in when its password is reset', async () => {
  expect(await afterReset(authFor(testEnvironment), true)).toEqual({
    verified: true,
    ways: ['credential', 'discord'],
    secondFactors: 1,
    standingAccessEnded: false,
  })
})

it('links a provider the native shell asked for only once the shell, signed in, redeems its proof', async () => {
  const auth = authFor(
    { ...testEnvironment, DISCORD_CLIENT_ID: 'discord-client', DISCORD_CLIENT_SECRET: 'discord-secret' },
    [],
    undefined,
    undefined,
    fakeAttestation(),
  )
  const created = await auth.api.signUpEmail({
    body: { email: `${randomUUID()}@example.com`, password: 'password1234', name: 'Native linker' },
    returnHeaders: true,
  })
  const cookie = created.headers.get('set-cookie')!.split(';')[0]!
  const playerId = created.response.user.id
  const linked = async () =>
    (await local.database.select({ provider: account.providerId }).from(account).where(eq(account.userId, playerId)))
      .map((row) => row.provider)
      .toSorted()
  vi.stubGlobal('fetch', (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.pathname === '/api/oauth2/token') return Response.json({ access_token: 'test-token', token_type: 'bearer', expires_in: 3600 })
    if (decodeURIComponent(url.pathname) === '/api/users/@me')
      return Response.json({ id: '202', username: 'Player', avatar: null, discriminator: '1', email: 'player@example.com', verified: true })
    throw new Error(`Unexpected OAuth request: ${url.pathname}`)
  })
  try {
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const post = (endpoint: string, body: unknown, headers: Record<string, string> = {}) =>
      auth.handler(
        new Request(`https://praetorium.gg/api/auth${endpoint}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'https://praetorium.gg', ...headers },
          body: JSON.stringify(body),
        }),
      )
    // The browser the shell opens holds no session.
    const { state, exchange: proof } = await verifiedStart(auth, { action: 'link', challenge, provider: 'discord', next: '/profile' })
    const callback = await auth.handler(
      new Request(`https://praetorium.gg/api/auth/callback/discord?state=${encodeURIComponent(state)}&code=test-code`),
    )
    const landing = new URL(callback.headers.get('location')!)
    const code = returnCode(callback)
    const proven = await linked()
    const signedOut = await post('/native-auth-token/exchange', { ...proof, verifier, code })
    const refused = await linked()
    const redeemed = await post('/native-auth-token/exchange', { ...proof, verifier, code }, { cookie })
    expect([landing.pathname, proven, signedOut.status, refused, redeemed.status, await linked()]).toEqual([
      '/native-auth/return',
      ['credential'],
      400,
      ['credential'],
      200,
      ['credential', 'discord'],
    ])
  } finally {
    vi.unstubAllGlobals()
  }
})

it.each([
  ['http://127.0.0.1:3000', 'http://localhost:3000'],
  ['http://localhost:3000', 'http://127.0.0.1:3000'],
])('signs in from the other loopback hostname when APP_URL is %s', async (appUrl, browserOrigin) => {
  const auth = authFor({ APP_URL: appUrl, AUTH_RATE_LIMIT: 'off' })
  const email = `${randomUUID()}@example.com`
  await auth.api.signUpEmail({ body: { email, password: 'password1234', name: 'Local player' } })
  const response = await auth.handler(
    new Request(`${browserOrigin}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: browserOrigin, Cookie: 'existing=1' },
      body: JSON.stringify({ email, password: 'password1234' }),
    }),
  )
  expect(response.status).toBe(200)
})

it.each(['', '   '])('refuses an email sign-up whose name is %j, since the name is public', async (name) => {
  const auth = authFor({ APP_URL: 'http://127.0.0.1:3000', AUTH_RATE_LIMIT: 'off' })
  await expect(auth.api.signUpEmail({ body: { email: `${randomUUID()}@example.com`, password: 'password1234', name } })).rejects.toThrow(
    'Enter your name.',
  )
})

it.each(['http://localhost:3001', 'https://example.com'])('rejects sign-in from %s for a local app', async (browserOrigin) => {
  const appUrl = 'http://127.0.0.1:3000'
  const auth = authFor({ APP_URL: appUrl, AUTH_RATE_LIMIT: 'off' })
  const response = await auth.handler(
    new Request(`${appUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: browserOrigin, Cookie: 'existing=1' },
      body: JSON.stringify({ email: 'missing@example.com', password: 'password1234' }),
    }),
  )
  expect(response.status).toBe(403)
})

it('does not trust loopback sign-in origins for a hosted app', async () => {
  const auth = authFor({ APP_URL: 'https://praetorium.gg', AUTH_RATE_LIMIT: 'off' })
  const response = await auth.handler(
    new Request('https://praetorium.gg/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000', Cookie: 'existing=1' },
      body: JSON.stringify({ email: 'missing@example.com', password: 'password1234' }),
    }),
  )
  expect(response.status).toBe(403)
})

it.each([false, true])('authorizes an MCP client with consent and resource-bound scopes (management %s)', async (management) => {
  const scope = management ? 'mcp:read mcp:write mcp:manage offline_access' : 'mcp:read mcp:write offline_access'
  const email = management ? 'mcp-manage@example.com' : 'mcp@example.com'
  const events: AuthEvent[] = []
  const auth = authFor({ APP_URL: 'https://praetorium.gg', AUTH_RATE_LIMIT: 'off' }, [], events)
  const metadata = await auth.handler(new Request('https://praetorium.gg/.well-known/oauth-protected-resource/mcp'))
  expect(await metadata.json()).toMatchObject({
    resource: 'https://praetorium.gg/mcp',
    authorization_servers: ['https://praetorium.gg/api/auth'],
    scopes_supported: ['mcp:read', 'mcp:write', 'mcp:manage'],
  })

  const registered = await auth.handler(
    new Request('https://praetorium.gg/api/auth/oauth2/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Test MCP',
        redirect_uris: ['https://client.example/callback'],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
    }),
  )
  expect(registered.status).toBe(201)
  const { client_id: clientId } = await registered.json()

  const signup = await auth.api.signUpEmail({
    body: { email, password: 'password1234', name: 'MCP player' },
    returnHeaders: true,
  })
  const cookie = signup.headers.get('set-cookie')?.split(';')[0]
  if (!cookie) throw new Error('Missing session cookie')
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const authorizeUrl = new URL('https://praetorium.gg/api/auth/oauth2/authorize')
  for (const [key, value] of Object.entries({
    client_id: clientId,
    redirect_uri: 'https://client.example/callback',
    response_type: 'code',
    scope,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: 'https://praetorium.gg/mcp',
    state: 'test-state',
  }))
    authorizeUrl.searchParams.set(key, value)
  const authorize = await auth.handler(new Request(authorizeUrl, { headers: { cookie } }))
  expect(authorize.status).toBe(302)
  const consentUrl = authorize.headers.get('location')
  if (!consentUrl) throw new Error('Missing consent redirect')
  const signedConsent = new URL(consentUrl, 'https://praetorium.gg')
  const consentSecret = (await auth.$context).secret
  expect(await validConsentQuery(signedConsent.search.slice(1), consentSecret)).toBe(true)
  signedConsent.searchParams.set('scope', 'mcp:write')
  expect(await validConsentQuery(signedConsent.search.slice(1), consentSecret)).toBe(false)
  const answerConsent = (accept: boolean) =>
    auth.handler(
      new Request('https://praetorium.gg/api/auth/oauth2/consent', {
        method: 'POST',
        headers: { cookie, 'Content-Type': 'application/json', Origin: 'https://praetorium.gg' },
        body: JSON.stringify({ accept, oauth_query: new URL(consentUrl, 'https://praetorium.gg').search.slice(1) }),
      }),
    )
  await answerConsent(false)
  const consent = await answerConsent(true)
  expect(consent.status).toBe(200)
  const consentResult = await consent.json()
  const code = new URL(consentResult.url).searchParams.get('code')
  if (!code) throw new Error('Missing authorization code')
  const token = await auth.handler(
    new Request('https://praetorium.gg/api/auth/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        redirect_uri: 'https://client.example/callback',
        code_verifier: verifier,
        resource: 'https://praetorium.gg/mcp',
      }),
    }),
  )
  expect(token.status).toBe(200)
  const issued = await token.json()
  const { payload } = await jwtVerify(issued.access_token, createLocalJWKSet(await auth.api.getJwks()), {
    issuer: 'https://praetorium.gg/api/auth',
    audience: 'https://praetorium.gg/mcp',
  })
  expect(payload).toMatchObject({ sub: signup.response.user.id, client_id: clientId, scope })
  expect(Boolean(await auth.mcpGrant(signup.response.user.id, clientId))).toBe(true)
  expect(Boolean(await auth.mcpGrant(signup.response.user.id, clientId, 'mcp:manage'))).toBe(management)
  const consents = await auth.api.getOAuthConsents({ headers: new Headers({ cookie }) })
  await local.database.insert(oauthConsent).values({
    id: randomUUID(),
    clientId,
    userId: signup.response.user.id,
    resources: ['https://praetorium.gg/mcp'],
    scopes: ['mcp:read'],
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  await auth.revokeMcpConsent(signup.response.user.id, consents[0]!.id)
  expect(await auth.mcpGrant(signup.response.user.id, clientId)).toBeNull()
  expect(events.filter(({ event }) => event.startsWith('mcp_'))).toEqual(
    ['mcp_connected', 'mcp_disconnected'].map((event) => ({
      userId: signup.response.user.id,
      event,
      properties: { client: 'Test MCP', write: true },
    })),
  )
  expect(await local.database.select().from(oauthAccessToken).where(eq(oauthAccessToken.clientId, clientId))).toHaveLength(0)
  expect(await local.database.select().from(oauthRefreshToken).where(eq(oauthRefreshToken.clientId, clientId))).toHaveLength(0)

  await auth.api.signOut({ headers: new Headers({ cookie }) })
  const signedOutAuthorize = await auth.handler(new Request(authorizeUrl))
  const loginUrl = signedOutAuthorize.headers.get('location')
  if (!loginUrl) throw new Error('Missing login redirect')
  expect(new URL(loginUrl, 'https://praetorium.gg').pathname).toBe('/sign-in')
  const login = await auth.handler(
    new Request('https://praetorium.gg/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://praetorium.gg' },
      body: JSON.stringify({
        email,
        password: 'password1234',
        oauth_query: new URL(loginUrl, 'https://praetorium.gg').search.slice(1),
      }),
    }),
  )
  expect(login.status).toBe(200)
  expect(await login.json()).toMatchObject({ url: expect.stringContaining('/mcp-consent?') })
  const signedInCookie = login.headers.get('set-cookie')?.split(';')[0]
  if (!signedInCookie) throw new Error('Missing login session cookie')
  const resumed = await auth.handler(
    new Request(`https://praetorium.gg/api/auth/oauth2/authorize${new URL(loginUrl, 'https://praetorium.gg').search}`, {
      headers: { cookie: signedInCookie },
    }),
  )
  expect(resumed.headers.get('location')).toContain('/mcp-consent?')
})

it('reads profiles and preserves the last sign-in method', async () => {
  const auth = authFor({ APP_URL: 'https://praetorium.gg', AUTH_RATE_LIMIT: 'off' })
  const created = await auth.api.signUpEmail({
    body: { email: 'linked@example.com', password: 'password1234', name: 'Linked user' },
    returnHeaders: true,
  })
  const cookie = created.headers.get('set-cookie')?.split(';')[0]
  if (!cookie) throw new Error('Sign-up did not set a session cookie')
  const current = await auth.api.getSession({ headers: new Headers({ cookie }) })
  if (!current) throw new Error('Sign-up did not create a session')
  const accounts = new AccountRepository(local.database)
  expect((await accounts.profileByUserId(current.user.id))?.name).toBe('Linked user')
  expect((await accounts.adminUserRows({ query: 'Linked user' }, [])).users.map((row) => row.id)).toContain(current.user.id)
  expect((await accounts.searchPlayerRows('someone-else', 'Linked user', null, 20)).map((row) => row.id)).toContain(current.user.id)
  expect(await accounts.unlinkAccount(current.user.id, 'credential', ['credential', 'discord'])).toEqual({ status: 'last-method' })
  await local.database.insert(account).values({
    id: 'linked-discord-account',
    accountId: 'linked-discord-id',
    providerId: 'discord',
    userId: current.user.id,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  expect(await accounts.unlinkAccount(current.user.id, 'credential', ['credential', 'discord'])).toMatchObject({ status: 'removed' })
  expect(await accounts.unlinkAccount(current.user.id, 'discord', ['credential', 'discord'])).toEqual({ status: 'last-method' })
  expect(await local.database.select({ id: account.id }).from(account).where(eq(account.userId, current.user.id))).toHaveLength(1)
})

const testEnvironment = { APP_URL: 'https://praetorium.gg', AUTH_RATE_LIMIT: 'off' }

async function signUpAs(auth: ReturnType<typeof authFor>, name: string, role: 'admin' | 'user') {
  const created = await auth.api.signUpEmail({
    body: { email: `${randomUUID()}@example.com`, password: 'password1234', name },
    returnHeaders: true,
  })
  const cookie = created.headers.get('set-cookie')?.split(';')[0]
  if (!cookie) throw new Error('Sign-up did not set a session cookie')
  const current = await auth.api.getSession({ headers: new Headers({ cookie }) })
  if (!current) throw new Error('Sign-up did not create a session')
  await local.database.update(user).set({ role }).where(eq(user.id, current.user.id))
  return current
}

it('records a deleted player, so a restore from an older backup can delete their data again', async () => {
  const auth = authFor(testEnvironment)
  const actor = await signUpAs(auth, 'Recording admin', 'admin')
  const target = await signUpAs(auth, 'Recorded player', 'user')
  await auth.deleteUserAsAdmin(actor.user.id, target.user.id)
  expect(await local.database.select({ id: deletedUser.id }).from(deletedUser).where(eq(deletedUser.id, target.user.id))).toEqual([
    { id: target.user.id },
  ])
})

it('deletes a player for an administrator after clearing their product data and sessions', async () => {
  const deleted: string[] = []
  const auth = authFor(testEnvironment, deleted)
  const actor = await signUpAs(auth, 'Deleting admin', 'admin')
  const target = await signUpAs(auth, 'Deleted player', 'user')
  expect(await auth.deleteUserAsAdmin(actor.user.id, target.user.id)).toBe('deleted')
  expect({
    deleted,
    remaining: await local.database.select({ id: user.id }).from(user).where(eq(user.id, target.user.id)),
  }).toEqual({ deleted: [target.user.id], remaining: [] })
})

it('refuses an administrator deletion of themselves, another administrator, or by a player', async () => {
  const deleted: string[] = []
  const auth = authFor(testEnvironment, deleted)
  const actor = await signUpAs(auth, 'Refusing admin', 'admin')
  const otherAdmin = await signUpAs(auth, 'Other admin', 'admin')
  const player = await signUpAs(auth, 'Refused player', 'user')
  expect({
    results: [
      await auth.deleteUserAsAdmin(actor.user.id, actor.user.id),
      await auth.deleteUserAsAdmin(actor.user.id, otherAdmin.user.id),
      await auth.deleteUserAsAdmin(player.user.id, otherAdmin.user.id),
      await auth.deleteUserAsAdmin(actor.user.id, 'missing-user'),
    ],
    deleted,
  }).toEqual({ results: ['self', 'admin', 'forbidden', 'missing'], deleted: [] })
})

it('remembers that a player opened the app for 30 days', async () => {
  const { user: player } = await signUpAs(authFor(testEnvironment), 'App player', 'user')
  const accounts = new AccountRepository(local.database)
  const opened = new Date('2026-11-01T12:00:00Z')
  const daysLater = (days: number) => new Date(opened.getTime() + days * 24 * 60 * 60 * 1_000)
  expect([
    await accounts.usesApp(player.id, false, opened),
    await accounts.usesApp(player.id, true, opened),
    await accounts.usesApp(player.id, false, daysLater(29)),
    await accounts.usesApp(player.id, false, daysLater(30)),
  ]).toEqual([false, true, true, false])
})

it('writes an app open at most once a day', async () => {
  const { user: player } = await signUpAs(authFor(testEnvironment), 'Daily app player', 'user')
  const accounts = new AccountRepository(local.database)
  const recorded = async () => (await local.database.select({ at: user.lastNativeAppAt }).from(user).where(eq(user.id, player.id)))[0]?.at
  const first = new Date('2026-11-01T12:00:00Z')
  const nextDay = new Date('2026-11-02T12:00:00Z')
  await accounts.usesApp(player.id, true, first)
  await accounts.usesApp(player.id, true, new Date(nextDay.getTime() - 1))
  const withinDay = await recorded()
  await accounts.usesApp(player.id, true, nextDay)
  expect({ withinDay, afterDay: await recorded() }).toEqual({ withinDay: first, afterDay: nextDay })
})

it('records when a player was last seen without counting an administrator viewing as them', async () => {
  const auth = authFor(testEnvironment)
  const admin = await signUpAs(auth, 'Viewing admin', 'admin')
  const player = await signUpAs(auth, 'Viewed player', 'user')
  const seen = async () => (await local.database.select({ at: user.lastSeenAt }).from(user).where(eq(user.id, player.user.id)))[0]?.at
  const signedUp = await seen()
  const adminSignIn = await auth.api.signInEmail({ body: { email: admin.user.email, password: 'password1234' }, returnHeaders: true })
  const adminCookie = adminSignIn.headers.get('set-cookie')?.split(';')[0]
  if (!adminCookie) throw new Error('Sign-in did not set a session cookie')
  await auth.api.impersonateUser({ body: { userId: player.user.id }, headers: new Headers({ cookie: adminCookie }) })
  expect({ signedUp, afterViewing: await seen() }).toEqual({ signedUp: player.session.updatedAt, afterViewing: player.session.updatedAt })
})

async function insertPlayers(
  rows: { name: string; lastSeenAt?: Date | null; role?: 'admin' | 'user'; twoFactorEnabled?: boolean; emailVerified?: boolean }[],
) {
  const now = new Date()
  const ids = rows.map(() => randomUUID())
  await local.database.insert(user).values(
    rows.map((row, index) => ({
      id: ids[index]!,
      name: row.name,
      email: `${ids[index]}@example.com`,
      emailVerified: row.emailVerified ?? true,
      createdAt: new Date(now.getTime() - index),
      updatedAt: now,
      role: row.role ?? 'user',
      twoFactorEnabled: row.twoFactorEnabled ?? false,
      lastSeenAt: row.lastSeenAt ?? null,
    })),
  )
  return ids
}

it('pages through players by last seen with never-seen players last', async () => {
  const tag = randomUUID()
  const [never, older, newer] = await insertPlayers([
    { name: `Sorted ${tag} never` },
    { name: `Sorted ${tag} older`, lastSeenAt: new Date(1_000) },
    { name: `Sorted ${tag} newer`, lastSeenAt: new Date(2_000) },
  ])
  const accounts = new AccountRepository(local.database)
  const pages = await Promise.all(
    [0, 1, 2].map((page) => accounts.adminUserRows({ query: `Sorted ${tag}`, sort: 'seen', page, pageSize: 1 }, [])),
  )
  expect(pages.map(({ users, total }) => ({ id: users[0]?.id, total }))).toEqual([
    { id: newer, total: 3 },
    { id: older, total: 3 },
    { id: never, total: 3 },
  ])
})

it('sorts players by name in either direction', async () => {
  const tag = randomUUID()
  await insertPlayers([{ name: `Named ${tag} b` }, { name: `Named ${tag} A` }, { name: `Named ${tag} c` }])
  const accounts = new AccountRepository(local.database)
  const names = async (descending: boolean) =>
    (await accounts.adminUserRows({ query: `Named ${tag}`, sort: 'name', descending }, [])).users.map((row) => row.name.split(' ').at(-1))
  expect({ ascending: await names(false), descending: await names(true) }).toEqual({
    ascending: ['A', 'b', 'c'],
    descending: ['c', 'b', 'A'],
  })
})

it('narrows players by role', async () => {
  const tag = randomUUID()
  await insertPlayers([{ name: `Filtered ${tag} admin`, role: 'admin' }, { name: `Filtered ${tag} user` }])
  const accounts = new AccountRepository(local.database)
  const names = async (role: ('admin' | 'user')[]) =>
    (await accounts.adminUserRows({ query: `Filtered ${tag}`, sort: 'name', descending: false, role }, [])).users.map((row) =>
      row.name.split(' ').at(-1),
    )
  expect({ admins: await names(['admin']), users: await names(['user']), either: await names(['admin', 'user']) }).toEqual({
    admins: ['admin'],
    users: ['user'],
    either: ['admin', 'user'],
  })
})

it('counts players by role beside the search, whichever roles are chosen', async () => {
  const tag = randomUUID()
  const [, , practice] = await insertPlayers([
    { name: `Roles ${tag} admin`, role: 'admin' },
    { name: `Roles ${tag} user` },
    { name: `Roles ${tag} practice` },
    { name: `Elsewhere ${tag}` },
  ])
  const accounts = new AccountRepository(local.database)
  expect(await accounts.adminUserRoleCounts({ query: `Roles ${tag}`, role: ['admin'] }, [practice!])).toEqual({ admin: 1, user: 1 })
})

function productWithRosters(rosters: Map<string, number>) {
  const product = {
    practiceOpponentIds: async () => [],
    productStats: async (ids: readonly string[]) => {
      if (ids.length > 100) throw new Error('Invalid product stats query')
      return new Map(
        ids.map((id) => [
          id,
          { userId: id, rosterCount: rosters.get(id) ?? 0, battleCount: 0, sealedEventCount: 0, friendCount: 0, practiceOpponent: false },
        ]),
      )
    },
  }
  return new ProductRepository(new AccountRepository(local.database), product as unknown as ProductOperator)
}

it('sorts players by roster count either way, newest first among ties, a page at a time', async () => {
  const tag = randomUUID()
  const [newest, middle, oldest] = await insertPlayers([
    { name: `Counted ${tag} newest` },
    { name: `Counted ${tag} middle` },
    { name: `Counted ${tag} oldest` },
  ])
  const repository = productWithRosters(
    new Map([
      [newest!, 2],
      [oldest!, 2],
    ]),
  )
  const ids = async (descending: boolean, page = 0, pageSize = 25) =>
    (await repository.adminUsers({ query: `Counted ${tag}`, sort: 'rosters', descending, page, pageSize })).users.map((row) => row.id)
  expect({ descending: await ids(true), ascending: await ids(false), secondPage: await ids(true, 1, 2) }).toEqual({
    descending: [newest, oldest, middle],
    ascending: [middle, newest, oldest],
    secondPage: [middle],
  })
})

it('counts every matching player when sorting by a count beyond one stats batch', async () => {
  const tag = randomUUID()
  const players = await insertPlayers(Array.from({ length: 101 }, (_, index) => ({ name: `Batched ${tag} ${index}` })))
  const repository = productWithRosters(new Map([[players.at(-1)!, 1]]))
  const page = await repository.adminUsers({ query: `Batched ${tag}`, sort: 'rosters', pageSize: 1 })
  expect({ first: page.users[0]?.id, rosters: page.users[0]?.rosterCount, total: page.total }).toEqual({
    first: players.at(-1),
    rosters: 1,
    total: 101,
  })
})

it('lists a player’s live sessions without their tokens and ends only that player’s session', async () => {
  const auth = authFor(testEnvironment)
  const player = await signUpAs(auth, 'Session player', 'user')
  const other = await signUpAs(auth, 'Other session player', 'user')
  const listed = await auth.userSessions(player.user.id)
  expect({
    ids: listed.map((row) => row.id),
    tokens: listed.some((row) => 'token' in row),
    foreign: await auth.revokeUserSession(other.user.id, player.session.id),
    own: await auth.revokeUserSession(player.user.id, player.session.id),
    after: (await auth.userSessions(player.user.id)).length,
  }).toEqual({ ids: [player.session.id], tokens: false, foreign: false, own: true, after: 0 })
})

it('renames a player and removes their picture through the profile checks', async () => {
  const checked: Record<string, unknown>[] = []
  const auth = createAuth(local.database, secret, {
    environment: testEnvironment,
    deleteUserData: async () => {},
    storeSocialAvatar: async () => null,
    updateProfile: async (data) => {
      checked.push(data)
      return data.name === '' ? { ok: false, error: 'Enter a display name.' } : { ok: true, data }
    },
  })
  const player = await signUpAs(auth, 'Unmoderated name', 'user')
  await local.database.update(user).set({ image: 'https://example.com/picture.png' }).where(eq(user.id, player.user.id))
  const refused = await auth.moderateProfile(player.user.id, { name: '' })
  await auth.moderateProfile(player.user.id, { name: 'Moderated name' })
  await auth.moderateProfile(player.user.id, { image: null })
  const [row] = await local.database.select({ name: user.name, image: user.image }).from(user).where(eq(user.id, player.user.id))
  expect({ refused, checked, row }).toEqual({
    refused: { ok: false, error: 'Enter a display name.' },
    checked: [{ name: '' }, { name: 'Moderated name' }, { image: null }],
    row: { name: 'Moderated name', image: null },
  })
})

it('hands a picture a player uploads for their own profile to screening with their id', async () => {
  const uploads: [string, string][] = []
  const auth = createAuth(local.database, secret, {
    environment: testEnvironment,
    deleteUserData: async () => {},
    storeSocialAvatar: async () => null,
    updateProfile: async (data) =>
      typeof data.image === 'string' && data.image.startsWith('data:')
        ? { ok: true, data: { image: 'https://example.com/stored.jpg' }, uploaded: data.image }
        : { ok: true, data },
    profilePictureUploaded: (userId, image) => void uploads.push([userId, image]),
  })
  const created = await auth.api.signUpEmail({
    body: { email: `${randomUUID()}@example.com`, password: 'password1234', name: 'Picture player' },
    returnHeaders: true,
  })
  const headers = new Headers({ cookie: created.headers.get('set-cookie')!.split(';')[0]! })
  await auth.api.updateUser({ body: { image: 'data:image/jpeg;base64,AAAA' }, headers })
  await auth.api.updateUser({ body: { name: 'Renamed player' }, headers })
  expect(uploads).toEqual([[created.response.user.id, 'data:image/jpeg;base64,AAAA']])
})

it('counts a social sign-in linked to an existing player, but not the password they signed up with', async () => {
  const added: [string, string][] = []
  const auth = createAuth(local.database, secret, {
    environment: testEnvironment,
    deleteUserData: async () => {},
    storeSocialAvatar: async () => null,
    updateProfile: async (data) => ({ ok: true, data }),
    captureSignInMethodAdded: async (userId, provider) => void added.push([userId, provider]),
  })
  const created = await auth.api.signUpEmail({
    body: { email: `${randomUUID()}@example.com`, password: 'password1234', name: 'Linking player' },
  })
  await (await auth.$context).internalAdapter.linkAccount({ userId: created.user.id, providerId: 'google', accountId: randomUUID() })
  expect(added).toEqual([[created.user.id, 'google']])
})

it('lists a player’s MCP connections and revokes one with every token it issued', async () => {
  const auth = authFor(testEnvironment)
  const player = await signUpAs(auth, 'Granting player', 'user')
  const now = new Date()
  const consents: string[] = []
  for (const [name, resource] of [
    ['Granted client', 'https://praetorium.gg/mcp'],
    ['Other resource client', 'https://elsewhere.example/mcp'],
  ] as const) {
    const clientId = `https://client.example/${randomUUID()}`
    const consentId = randomUUID()
    consents.push(consentId)
    await local.database.insert(oauthClient).values({ id: randomUUID(), clientId, name, redirectUris: [], createdAt: now })
    await local.database.insert(oauthConsent).values({
      id: consentId,
      clientId,
      userId: player.user.id,
      resources: [resource],
      scopes: ['mcp:read'],
      createdAt: now,
      updatedAt: now,
    })
    await local.database.insert(oauthAccessToken).values({
      id: randomUUID(),
      token: randomUUID(),
      clientId,
      userId: player.user.id,
      scopes: ['mcp:read'],
      expiresAt: new Date(now.getTime() + 60_000),
      createdAt: now,
    })
  }
  const lastUsed = async () => (await auth.mcpConnectionsFor(player.user.id)).map((connection) => connection.lastUsedAt)
  const [granted] = await local.database
    .select({ clientId: oauthConsent.clientId })
    .from(oauthConsent)
    .where(eq(oauthConsent.id, consents[0]!))
  const minutes = (count: number) => new Date(now.getTime() + count * 60_000)
  // A use an older server wrote names no grant, so it isn't this one's, and the next call replaces it at once.
  await local.database.insert(mcpClientUse).values({ userId: player.user.id, clientId: granted!.clientId, lastUsedAt: minutes(-1) })
  const unused = await lastUsed()
  // A use within five minutes of the recorded one leaves it; a later one moves it.
  const grant = (await auth.mcpGrant(player.user.id, granted!.clientId))!
  await auth.recordMcpUse(grant, minutes(0))
  await auth.recordMcpUse(grant, minutes(4))
  const recorded = await lastUsed()
  await auth.recordMcpUse(grant, minutes(6))
  const moved = await lastUsed()
  const listed = (await auth.mcpConnectionsFor(player.user.id)).map((connection) => connection.name)
  await auth.revokeMcpConsent(player.user.id, consents[0]!)
  expect({
    unused,
    recorded,
    moved,
    listed,
    after: await auth.mcpConnectionsFor(player.user.id),
    uses: (await local.database.select().from(mcpClientUse).where(eq(mcpClientUse.userId, player.user.id))).length,
    tokens: (await local.database.select().from(oauthAccessToken).where(eq(oauthAccessToken.userId, player.user.id))).length,
  }).toEqual({
    unused: [null],
    recorded: [minutes(0)],
    moved: [minutes(6)],
    listed: ['Granted client'],
    after: [],
    uses: 0,
    tokens: 1,
  })
})

it('records an MCP use only against the grant that made the call', async () => {
  const auth = authFor(testEnvironment)
  const { user: player } = await signUpAs(auth, 'Reconnecting player', 'user')
  const now = new Date()
  const minutes = (count: number) => new Date(now.getTime() + count * 60_000)
  const clientId = `https://client.example/${randomUUID()}`
  await local.database
    .insert(oauthClient)
    .values({ id: randomUUID(), clientId, name: 'Reconnected client', redirectUris: [], createdAt: now })
  const connect = async (at: Date) => {
    await local.database.insert(oauthConsent).values({
      id: randomUUID(),
      clientId,
      userId: player.id,
      resources: ['https://praetorium.gg/mcp'],
      scopes: ['mcp:read'],
      createdAt: at,
      updatedAt: at,
    })
    return (await auth.mcpGrant(player.id, clientId))!
  }
  const lastUsed = async () => (await auth.mcpConnectionsFor(player.id)).map((connection) => connection.lastUsedAt)
  await auth.recordMcpUse(await connect(minutes(0)), minutes(1))
  // Recovering the unverified account removes the app; its new owner reconnects it and calls at once.
  const token = randomUUID()
  await (
    await auth.$context
  ).internalAdapter.createVerificationValue({
    identifier: `reset-password:${token}`,
    value: player.id,
    expiresAt: new Date(Date.now() + 60_000),
  })
  await auth.api.resetPassword({ body: { newPassword: 'another-password', token } })
  const recovered = await connect(minutes(2))
  await auth.recordMcpUse(recovered, minutes(3))
  const afterRecovery = await lastUsed()
  // A call already past the consent check when the app was revoked writes after the app reconnects.
  await auth.revokeMcpConsent(player.id, recovered.consentId)
  await auth.recordMcpUse(await connect(minutes(10)), minutes(11))
  await auth.recordMcpUse(recovered, minutes(20))
  expect({ afterRecovery, afterLateWrite: await lastUsed() }).toEqual({ afterRecovery: [minutes(3)], afterLateWrite: [minutes(11)] })
})

it('shows an MCP use under every consent the player holds for the app', async () => {
  const auth = authFor(testEnvironment)
  const { user: player } = await signUpAs(auth, 'Twice approving player', 'user')
  const now = new Date()
  const clientId = `https://client.example/${randomUUID()}`
  await local.database
    .insert(oauthClient)
    .values({ id: randomUUID(), clientId, name: 'Twice approved client', redirectUris: [], createdAt: now })
  // Two approvals at once can each store a consent.
  const consents = [randomUUID(), randomUUID()]
  for (const id of consents)
    await local.database.insert(oauthConsent).values({
      id,
      clientId,
      userId: player.id,
      resources: ['https://praetorium.gg/mcp'],
      scopes: ['mcp:read'],
      createdAt: now,
      updatedAt: now,
    })
  await auth.recordMcpUse({ consentId: consents[1]!, userId: player.id, clientId }, now)
  expect((await auth.mcpConnectionsFor(player.id)).map((connection) => connection.lastUsedAt)).toEqual([now, now])
})

const githubEnvironment = {
  APP_URL: 'https://praetorium.gg',
  AUTH_RATE_LIMIT: 'off',
  GITHUB_CLIENT_ID: 'github-client',
  GITHUB_CLIENT_SECRET: 'github-secret',
  GOOGLE_CLIENT_ID: 'google-client',
  GOOGLE_CLIENT_SECRET: 'google-secret',
}

it('starts GitHub sign-in with the configured OAuth app', async () => {
  const auth = authFor(githubEnvironment)

  expect((await auth.api.signInSocial({ body: { provider: 'github', callbackURL: '/' } })).url).toMatch(
    /^https:\/\/github\.com\/login\/oauth\/authorize\?/,
  )
})

it('signs a linked sponsor into the existing player account with GitHub', async () => {
  const userId = await playerWithGithub('github-returning@example.com', '9011')
  const accounts = new AccountRepository(local.database)
  await accounts.replaceGithubSponsors([{ githubId: '9011', public: true }])
  const auth = authFor(githubEnvironment)
  const start = await auth.handler(
    new Request('https://praetorium.gg/api/auth/sign-in/social', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://praetorium.gg' },
      body: JSON.stringify({ provider: 'github', callbackURL: '/profile' }),
    }),
  )
  const { url } = (await start.json()) as { url: string }
  const state = new URL(url).searchParams.get('state')
  if (!state) throw new Error('Missing OAuth state')
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const requestUrl = new URL(input instanceof Request ? input.url : input)
    if (requestUrl.pathname === '/login/oauth/access_token')
      return Response.json({ access_token: 'github-test-token', token_type: 'bearer' })
    if (requestUrl.pathname === '/user')
      return Response.json({ id: 9011, login: 'sponsor', name: 'Sponsor', email: 'github-returning@example.com', avatar_url: null })
    if (requestUrl.pathname === '/user/emails')
      return Response.json([{ email: 'github-returning@example.com', primary: true, verified: true }])
    throw new Error(`Unexpected OAuth request: ${requestUrl.origin}${requestUrl.pathname}`)
  })
  try {
    const callback = await auth.handler(
      new Request(`https://praetorium.gg/api/auth/callback/github?state=${encodeURIComponent(state)}&code=github-test-code`, {
        headers: { cookie: start.headers.get('set-cookie')?.split(';')[0] ?? '' },
      }),
    )
    expect(new URL(callback.headers.get('location') ?? '/', 'https://praetorium.gg').searchParams.get('error')).toBeNull()
    const cookie = callback.headers
      .getSetCookie()
      .find((value) => value.includes('session_token='))
      ?.split(';')[0]
    const signedIn = cookie ? await auth.api.getSession({ headers: new Headers({ cookie }) }) : null
    expect([callback.status, signedIn?.user.id, await accounts.githubSponsorship(userId)]).toEqual([302, userId, 'public'])
  } finally {
    vi.unstubAllGlobals()
  }
})

it('signs the native shell in through a proof, and never the browser it opened', async () => {
  const events: AuthEvent[] = []
  const auth = authFor(githubEnvironment, [], events, undefined, fakeAttestation())
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const requestUrl = new URL(input instanceof Request ? input.url : input)
    if (requestUrl.pathname === '/login/oauth/access_token')
      return Response.json({ access_token: 'github-test-token', token_type: 'bearer' })
    if (requestUrl.pathname === '/user')
      return Response.json({ id: 9077, login: 'native', name: 'Native', email: 'native-state@example.com', avatar_url: null })
    if (requestUrl.pathname === '/user/emails') return Response.json([{ email: 'native-state@example.com', primary: true, verified: true }])
    throw new Error(`Unexpected OAuth request: ${requestUrl.origin}${requestUrl.pathname}`)
  })
  try {
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const post = (endpoint: string, body: unknown) =>
      auth.handler(
        new Request(`https://praetorium.gg/api/auth${endpoint}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'https://praetorium.gg' },
          body: JSON.stringify(body),
        }),
      )
    const sessionCookie = (response: Response) =>
      response.headers
        .getSetCookie()
        .find((value) => value.includes('session_token='))
        ?.split(';')[0]
    const signIn = async () => {
      const ask = { action: 'sign-in', challenge, provider: 'github', next: '/rosters', requestSignUp: true } as const
      const { state, exchange } = await verifiedStart(auth, ask)
      const callback = await auth.handler(
        new Request(`https://praetorium.gg/api/auth/callback/github?state=${encodeURIComponent(state)}&code=github-test-code`),
      )
      const landing = new URL(callback.headers.get('location')!)
      const exchanged = await post('/native-auth-token/exchange', { ...exchange, verifier, code: returnCode(callback) })
      const cookie = sessionCookie(exchanged)
      const shell = cookie ? await auth.api.getSession({ headers: new Headers({ cookie }) }) : null
      return { page: landing.pathname, browser: sessionCookie(callback) ?? null, shell: shell?.user.email ?? null }
    }
    const first = await signIn()
    await signIn()
    const accountEvents = events.map((event) => event.event).filter((event) => event !== 'native_sign_in_progressed')
    expect([first, accountEvents]).toEqual([
      { page: '/native-auth/return', browser: null, shell: 'native-state@example.com' },
      ['account_created', 'account_signed_in'],
    ])
  } finally {
    vi.unstubAllGlobals()
  }
})

it('refuses native sign-in in the app it is switched off for, when it starts and when the WebView collects it', async () => {
  const auth = authFor({ ...githubEnvironment, NATIVE_SOCIAL_SIGN_IN_OFF: 'ios' }, [], undefined, undefined, fakeAttestation())
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const requestUrl = new URL(input instanceof Request ? input.url : input)
    if (requestUrl.pathname === '/login/oauth/access_token')
      return Response.json({ access_token: 'github-test-token', token_type: 'bearer' })
    if (requestUrl.pathname === '/user')
      return Response.json({ id: 9079, login: 'switched', name: 'Switched', email: 'native-off@example.com', avatar_url: null })
    if (requestUrl.pathname === '/user/emails') return Response.json([{ email: 'native-off@example.com', primary: true, verified: true }])
    throw new Error(`Unexpected OAuth request: ${requestUrl.origin}${requestUrl.pathname}`)
  })
  try {
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const iPhone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
    const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
    const post = (endpoint: string, body: unknown, userAgent: string) =>
      auth.handler(
        new Request(`https://praetorium.gg/api/auth${endpoint}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'https://praetorium.gg', 'user-agent': userAgent },
          body: JSON.stringify(body),
        }),
      )
    const refusedStart = await verifiedNonce(auth, 'ios')
    const ask = { action: 'sign-in', challenge, provider: 'github', next: '/rosters', requestSignUp: true } as const
    const { state, exchange: proof } = await verifiedStart(auth, ask, 'android')
    const callback = await auth.handler(
      new Request(`https://praetorium.gg/api/auth/callback/github?state=${encodeURIComponent(state)}&code=github-test-code`),
    )
    const code = returnCode(callback)
    const refusedExchange = await post('/native-auth-token/exchange', { ...proof, verifier, code }, `${iPhone} PraetoriumNative/1.5.1`)
    const exchanged = await post('/native-auth-token/exchange', { ...proof, verifier, code }, `${android} PraetoriumNative/1.5.1`)
    expect([refusedStart, refusedExchange.status, exchanged.status]).toEqual([503, 400, 200])
  } finally {
    vi.unstubAllGlobals()
  }
})

/**
 * Stands in for App Attest and Play Integrity: a start passes when its platform's own proof is the SHA-256 of exactly its
 * client data, a key and assertion on iOS and an integrity token alone on Android, as the real checks take.
 */
function fakeAttestation(platforms: NativeAuthPlatform[] = ['ios', 'android']): NativeAttestation {
  return {
    platforms: new Set(platforms),
    shellSettings: () => ({}),
    registerKey: async ({ attestation, challenge }) => attestation === `attested:${challenge}`,
    verifyStart: async (platform, proof, clientData) => {
      const digest = createHash('sha256').update(clientData).digest('base64url')
      const proved =
        platform === 'ios'
          ? Boolean(proof.keyId) && proof.assertion === digest && !proof.integrityToken
          : proof.integrityToken === digest && !proof.assertion && !proof.keyId
      return proved ? 'verified' : 'assertion_refused'
    },
  }
}

/** Posts as the shell's own native code does: JSON, its product token, no cookies and no Origin. */
const nativePost = (auth: ReturnType<typeof authFor>, endpoint: string, body: unknown) =>
  auth.handler(
    new Request(`https://praetorium.gg/api/auth${endpoint}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'PraetoriumNative/1.6.3' },
      body: JSON.stringify(body),
    }),
  )

const verifiedNonce = async (auth: ReturnType<typeof authFor>, platform: NativeAuthPlatform) => {
  const response = await nativePost(auth, '/native-auth-token/verified/nonce', { platform })
  return response.ok ? ((await response.json()) as { nonce: string }).nonce : response.status
}

type VerifiedAsk = { action: 'link' | 'sign-in'; challenge: string; provider: string; next: string; requestSignUp?: boolean }

/**
 * Starts a provider sign-in as a verified shell does, with a proof `fakeAttestation` accepts, and returns the state the
 * provider's callback carries and the exchange the shell collects with.
 */
async function verifiedStart(auth: ReturnType<typeof authFor>, ask: VerifiedAsk, platform: NativeAuthPlatform = 'ios') {
  const nonce = String(await verifiedNonce(auth, platform))
  const start = { platform, requestSignUp: false, ...ask }
  const digest = createHash('sha256')
    .update(verifiedNativeAuthClientData({ ...start, nonce, origin: 'https://praetorium.gg' }))
    .digest('base64url')
  const proof = platform === 'ios' ? { keyId: 'install', assertion: digest } : { integrityToken: digest }
  const started = await nativePost(auth, '/native-auth-token/verified/start', { ...start, nonce, ...proof })
  const { url, id, token } = (await started.json()) as { url: string; id: string; token: string }
  return { state: new URL(url).searchParams.get('state')!, exchange: { id, token } }
}

/** The code a verified start's https return carries, which collecting its exchange also takes. */
const returnCode = (response: Response) => new URL(response.headers.get('location')!).searchParams.get('code') ?? undefined

it('signs the native shell in only through a start the app proves, and gives the browser nothing to collect', async () => {
  const events: AuthEvent[] = []
  const auth = authFor(githubEnvironment, [], events, undefined, fakeAttestation())
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const requestUrl = new URL(input instanceof Request ? input.url : input)
    if (requestUrl.pathname === '/login/oauth/access_token')
      return Response.json({ access_token: 'github-test-token', token_type: 'bearer' })
    if (requestUrl.pathname === '/user')
      return Response.json({ id: 9080, login: 'verified', name: 'Verified', email: 'native-verified@example.com', avatar_url: null })
    if (requestUrl.pathname === '/user/emails')
      return Response.json([{ email: 'native-verified@example.com', primary: true, verified: true }])
    throw new Error(`Unexpected OAuth request: ${requestUrl.origin}${requestUrl.pathname}`)
  })
  try {
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const start = {
      platform: 'ios' as const,
      action: 'sign-in' as const,
      provider: 'github',
      next: '/rosters',
      requestSignUp: true,
      challenge,
    }
    const proof = (nonce: string, asked: typeof start = start) =>
      createHash('sha256')
        .update(verifiedNativeAuthClientData({ ...asked, nonce, origin: 'https://praetorium.gg' }))
        .digest('base64url')
    const startWith = (nonce: string, assertion: string, asked: typeof start = start) =>
      nativePost(auth, '/native-auth-token/verified/start', { ...asked, nonce, keyId: 'install', assertion })

    const forgedNonce = String(await verifiedNonce(auth, 'ios'))
    const forged = await startWith(forgedNonce, 'forged')
    // The refused start spent its nonce, so a real proof can't reuse it.
    const replayed = await startWith(forgedNonce, proof(forgedNonce))
    const otherNonce = String(await verifiedNonce(auth, 'ios'))
    const elsewhere = { ...start, challenge: createHash('sha256').update('another verifier').digest('base64url') }
    const otherChallenge = await startWith(otherNonce, proof(otherNonce), elsewhere)
    const nonce = String(await verifiedNonce(auth, 'ios'))
    const started = await startWith(nonce, proof(nonce))
    const { url, id, token } = (await started.json()) as { url: string; id: string; token: string }

    const state = new URL(url).searchParams.get('state')!
    const callback = await auth.handler(
      new Request(`https://praetorium.gg/api/auth/callback/github?state=${encodeURIComponent(state)}&code=github-test-code`),
    )
    const exchange = (body: Record<string, string>) =>
      auth.handler(
        new Request('https://praetorium.gg/api/auth/native-auth-token/exchange', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'https://praetorium.gg' },
          body: JSON.stringify(body),
        }),
      )
    const returned = new URL(callback.headers.get('location')!)
    const code = returned.searchParams.get('code') ?? ''
    const wrongVerifier = await exchange({ id, token, verifier: randomBytes(32).toString('base64url'), code })
    // Whoever started the sign-in and sent its provider address to someone else holds the exchange, but not the code
    // that only the browser's return carried.
    const withoutCode = await exchange({ id, token, verifier })
    const wrongCode = await exchange({ id, token, verifier, code: randomBytes(32).toString('base64url') })
    const exchanged = await exchange({ id, token, verifier, code })
    const cookie = exchanged.headers
      .getSetCookie()
      .find((value) => value.includes('session_token='))
      ?.split(';')[0]
    const shell = cookie ? await auth.api.getSession({ headers: new Headers({ cookie }) }) : null
    // The page spends the exchange after a sign-in, and may ask twice.
    for (const _attempt of [1, 2]) {
      await auth.handler(
        new Request('https://praetorium.gg/api/auth/native-auth-token/consume', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'https://praetorium.gg', 'user-agent': 'PraetoriumNative/1.6.3' },
          body: JSON.stringify({ id, token, verifier }),
        }),
      )
    }
    const progress = events.filter(({ event }) => event === 'native_sign_in_progressed').map(({ properties }) => properties)
    const shellSaw = { platform: 'ios', app_version: '1.6.3' }
    const browserSaw = { platform: 'ios', app_version: 'unknown' }
    // Whole events, so nothing of a token, nonce or person can slip into one.
    expect(progress).toEqual([
      { outcome: 'started', ...shellSaw },
      { outcome: 'refused', reason: 'assertion_refused', ...shellSaw },
      { outcome: 'refused', reason: 'nonce_expired', ...shellSaw },
      { outcome: 'started', ...shellSaw },
      { outcome: 'refused', reason: 'assertion_refused', ...shellSaw },
      { outcome: 'started', ...shellSaw },
      { outcome: 'verified', ...shellSaw },
      { outcome: 'refused', reason: 'exchange_refused', ...browserSaw },
      { outcome: 'refused', reason: 'exchange_refused', ...browserSaw },
      { outcome: 'succeeded', ...shellSaw },
    ])
    expect([
      forged.status,
      replayed.status,
      otherChallenge.status,
      started.status,
      callback.status,
      `${returned.origin}${returned.pathname}`,
      code.length,
      callback.headers.getSetCookie().some((value) => value.includes('session_token=')),
      wrongVerifier.status,
      withoutCode.status,
      wrongCode.status,
      shell?.user.email,
    ]).toEqual([
      403,
      409,
      403,
      200,
      302,
      'https://praetorium.gg/native-auth/return',
      43,
      false,
      400,
      400,
      400,
      'native-verified@example.com',
    ])
  } finally {
    vi.unstubAllGlobals()
  }
})

it('keeps verified native sign-in off for an app this server cannot verify or has switched off', async () => {
  const unconfigured = authFor(githubEnvironment)
  const iosOff = authFor({ ...githubEnvironment, NATIVE_SOCIAL_SIGN_IN_OFF: 'ios' }, [], undefined, undefined, fakeAttestation())
  const androidOnly = authFor(githubEnvironment, [], undefined, undefined, fakeAttestation(['android']))
  const both = authFor(githubEnvironment, [], undefined, undefined, fakeAttestation())
  // A nonce issued to the Android app never starts an iOS sign-in, even with a proof of that start.
  const androidNonce = String(await verifiedNonce(both, 'android'))
  const start = {
    platform: 'ios',
    action: 'sign-in',
    provider: 'github',
    next: '/rosters',
    requestSignUp: false,
    challenge: 'c'.repeat(43),
  }
  const assertion = createHash('sha256')
    .update(
      verifiedNativeAuthClientData({ ...start, platform: 'ios', action: 'sign-in', nonce: androidNonce, origin: 'https://praetorium.gg' }),
    )
    .digest('base64url')
  const crossed = await nativePost(both, '/native-auth-token/verified/start', {
    ...start,
    nonce: androidNonce,
    keyId: 'install',
    assertion,
  })
  // Switched off between the nonce and the step that spends it.
  const events: AuthEvent[] = []
  const justOff = authFor({ ...githubEnvironment, NATIVE_SOCIAL_SIGN_IN_OFF: 'ios' }, [], events, undefined, fakeAttestation())
  const nonce = String(await verifiedNonce(both, 'ios'))
  const lateStart = await nativePost(justOff, '/native-auth-token/verified/start', { ...start, nonce, assertion })
  const lateKey = await nativePost(justOff, '/native-auth-token/verified/key', { nonce, keyId: 'k', attestation: `attested:${nonce}` })
  expect(events.map(({ properties }) => properties.reason)).toEqual(['switched_off', 'switched_off'])
  expect([
    await verifiedNonce(unconfigured, 'ios'),
    await verifiedNonce(iosOff, 'ios'),
    typeof (await verifiedNonce(iosOff, 'android')),
    await verifiedNonce(androidOnly, 'ios'),
    crossed.status,
    lateStart.status,
    lateKey.status,
  ]).toEqual([503, 503, 'string', 503, 409, 503, 503])
})

it('takes the longest integrity token a start allows, and reports the steps answered before their endpoint', async () => {
  const events: AuthEvent[] = []
  const auth = authFor({ ...githubEnvironment, AUTH_RATE_LIMIT: 'on' }, [], events, undefined, {
    ...fakeAttestation(),
    verifyStart: async () => 'verified',
  })
  const post = async (step: string, body: Record<string, unknown>) =>
    answerAuthPost(
      new Request(`https://praetorium.gg/api/auth/native-auth-token/verified/${step}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'user-agent': 'PraetoriumNative/1.6.3', 'x-forwarded-for': '203.0.113.20' },
        body: JSON.stringify({ platform: 'android', ...body }),
      }),
      (request) => auth.handler(request),
      (properties) => events.push({ userId: '', event: 'native_sign_in_progressed', properties }),
    )
  const startWith = async (tokenLength: number) => {
    const { nonce } = (await (await post('nonce', {})).json()) as { nonce: string }
    const integrityToken = 'x'.repeat(tokenLength)
    const start = { action: 'sign-in', provider: 'github', next: '/rosters', requestSignUp: false, challenge: 'c'.repeat(43) }
    return (await post('start', { ...start, nonce, integrityToken })).status
  }
  const longest = await startWith(INTEGRITY_TOKEN_MAX)
  const tooLong = await startWith(INTEGRITY_TOKEN_MAX + 1)
  // Two nonces are spent of the address's twenty.
  const nonces: number[] = []
  for (let asked = 0; asked < 19; asked += 1) nonces.push((await post('nonce', {})).status)
  const progress = events.map(({ properties }) => properties)
  const refused = progress.filter(({ outcome }) => outcome === 'refused')

  expect([longest, tooLong, nonces.at(-2), nonces.at(-1)]).toEqual([200, 400, 200, 429])
  const shell = { outcome: 'refused', platform: 'android', app_version: '1.6.3' }
  expect(progress).toContainEqual({ ...shell, outcome: 'verified', token_dots: 0, token_kilobytes: INTEGRITY_TOKEN_MAX / 1024 })
  expect(refused).toEqual([
    { ...shell, reason: 'invalid_request' },
    { ...shell, reason: 'rate_limited' },
  ])
})

it.each([
  { reason: 'google_unreachable' as const, status: 503 },
  { reason: 'quota_spent' as const, status: 503 },
  { reason: 'credential_refused' as const, status: 503 },
  { reason: 'decode_error' as const, status: 503 },
  { reason: 'unreadable_token' as const, status: 409 },
  { reason: 'certificate_mismatch' as const, status: 403 },
])('answers a start refused for $reason with $status, naming the reason only in its event', async ({ reason, status }) => {
  const events: AuthEvent[] = []
  const auth = authFor(githubEnvironment, [], events, undefined, { ...fakeAttestation(), verifyStart: async () => reason })
  const nonce = String(await verifiedNonce(auth, 'android'))
  const refused = await nativePost(auth, '/native-auth-token/verified/start', {
    platform: 'android',
    action: 'sign-in',
    provider: 'github',
    next: '/rosters',
    requestSignUp: false,
    challenge: 'c'.repeat(43),
    nonce,
    integrityToken: 'secret.token',
  })
  expect([refused.status, (await refused.text()).includes(reason)]).toEqual([status, false])
  const shape = { token_dots: 1, token_kilobytes: 1 }
  expect(events.at(-1)?.properties).toEqual({ outcome: 'refused', reason, platform: 'android', app_version: '1.6.3', ...shape })
})

it.each([
  { error: 'access_denied', reason: 'provider_cancelled' },
  { error: 'server_error', reason: 'provider_refused' },
])('records a provider that answers a verified start with $error as $reason', async ({ error, reason }) => {
  const events: AuthEvent[] = []
  const auth = authFor(githubEnvironment, [], events, undefined, { ...fakeAttestation(), verifyStart: async () => 'verified' })
  const started = await nativePost(auth, '/native-auth-token/verified/start', {
    platform: 'android',
    action: 'sign-in',
    provider: 'github',
    next: '/rosters',
    requestSignUp: false,
    challenge: 'c'.repeat(43),
    nonce: String(await verifiedNonce(auth, 'android')),
  })
  const state = new URL(((await started.json()) as { url: string }).url).searchParams.get('state')!
  await auth.handler(new Request(`https://praetorium.gg/api/auth/callback/github?state=${encodeURIComponent(state)}&error=${error}`))
  // The browser the provider answers in names no app version, so the start's is kept for it.
  expect(events.at(-1)?.properties).toEqual({ outcome: 'refused', reason, platform: 'android', app_version: '1.6.3' })
})

it.each<{ answers: string; token?: () => Response; user?: object; emails?: object[]; error: string; reason: string }>([
  {
    answers: 'an error for the code',
    token: () => Response.json({}, { status: 500 }),
    error: 'provider_refused',
    reason: 'provider_refused',
  },
  {
    answers: 'nothing at all',
    token: () => {
      throw new TypeError('fetch failed')
    },
    error: 'provider_refused',
    reason: 'provider_refused',
  },
  {
    answers: 'a coded refusal',
    token: () => {
      throw new APIError('FORBIDDEN', { code: 'BLOCKED', message: 'blocked' })
    },
    error: 'BLOCKED',
    reason: 'provider_refused',
  },
  { answers: 'no user', user: undefined, error: 'provider_refused', reason: 'provider_refused' },
  {
    answers: 'a user without an id',
    user: { login: 'nobody', name: 'Nobody', avatar_url: null },
    error: 'provider_refused',
    reason: 'provider_refused',
  },
  {
    answers: 'a user without an email',
    user: { id: 9181, login: 'quiet', name: 'Quiet', email: null, avatar_url: null },
    emails: [],
    error: 'email_not_found',
    reason: 'account_refused',
  },
  {
    answers: "someone else's unverified email",
    user: { id: 9182, login: 'other', name: 'Other', email: 'native-taken@example.com', avatar_url: null },
    emails: [{ email: 'native-taken@example.com', primary: true, verified: false }],
    error: 'account_not_linked',
    reason: 'account_refused',
  },
])('returns a verified native start to the app without a session when the provider answers $answers', async (provider) => {
  const events: AuthEvent[] = []
  const auth = authFor(githubEnvironment, [], events, undefined, { ...fakeAttestation(), verifyStart: async () => 'verified' })
  await auth.api
    .signUpEmail({ body: { email: 'native-taken@example.com', password: 'password1234', name: 'Holder' }, headers: new Headers() })
    .catch(() => null)
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input)
    if (pathname === '/login/oauth/access_token')
      return provider.token?.() ?? Response.json({ access_token: 'github-test-token', token_type: 'bearer' })
    if (pathname === '/user') return provider.user ? Response.json(provider.user) : Response.json({}, { status: 401 })
    return Response.json(provider.emails ?? [])
  })
  try {
    const started = await nativePost(auth, '/native-auth-token/verified/start', {
      platform: 'android',
      action: 'sign-in',
      provider: 'github',
      next: '/rosters',
      requestSignUp: true,
      challenge: 'c'.repeat(43),
      nonce: String(await verifiedNonce(auth, 'android')),
    })
    const state = new URL(((await started.json()) as { url: string }).url).searchParams.get('state')!
    const callback = await auth.handler(
      new Request(`https://praetorium.gg/api/auth/callback/github?state=${encodeURIComponent(state)}&code=github-test-code`),
    )
    const returned = new URL(callback.headers.get('location')!)
    expect([returned.pathname, returned.searchParams.get('error'), returned.searchParams.has('code')]).toEqual([
      '/native-auth/return',
      provider.error,
      false,
    ])
    expect(events.at(-1)?.properties).toEqual({
      outcome: 'refused',
      reason: provider.reason,
      platform: 'android',
      app_version: '1.6.3',
    })
  } finally {
    vi.unstubAllGlobals()
  }
})

it.each<{ after: string; id: number; token?: string; change?: (userId: string) => Promise<unknown> }>([
  { after: 'naming another exchange', id: 9191, token: 'x'.repeat(43) },
  { after: 'its session ended', id: 9192, change: (userId) => local.database.delete(session).where(eq(session.userId, userId)) },
  { after: 'the provider was unlinked', id: 9193, change: (userId) => local.database.delete(account).where(eq(account.userId, userId)) },
])('refuses to collect a verified sign-in after $after, and records it', async ({ id: githubId, token, change }) => {
  const events: AuthEvent[] = []
  const auth = authFor(githubEnvironment, [], events, undefined, { ...fakeAttestation(), verifyStart: async () => 'verified' })
  const email = `native-collect-${githubId}@example.com`
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input)
    if (pathname === '/login/oauth/access_token') return Response.json({ access_token: 'github-test-token', token_type: 'bearer' })
    if (pathname === '/user') return Response.json({ id: githubId, login: 'collect', name: 'Collect', email, avatar_url: null })
    return Response.json([{ email, primary: true, verified: true }])
  })
  try {
    const verifier = randomBytes(32).toString('base64url')
    const started = await nativePost(auth, '/native-auth-token/verified/start', {
      platform: 'android',
      action: 'sign-in',
      provider: 'github',
      next: '/rosters',
      requestSignUp: true,
      challenge: createHash('sha256').update(verifier).digest('base64url'),
      nonce: String(await verifiedNonce(auth, 'android')),
    })
    const start = (await started.json()) as { url: string; id: string; token: string }
    const state = new URL(start.url).searchParams.get('state')!
    const callback = await auth.handler(
      new Request(`https://praetorium.gg/api/auth/callback/github?state=${encodeURIComponent(state)}&code=github-test-code`),
    )
    const code = new URL(callback.headers.get('location')!).searchParams.get('code')
    const [player] = await local.database.select({ id: user.id }).from(user).where(eq(user.email, email))
    await change?.(player!.id)
    const collected = await auth.handler(
      new Request('https://praetorium.gg/api/auth/native-auth-token/exchange', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://praetorium.gg',
          'user-agent': 'Mozilla/5.0 (Linux; Android 15) PraetoriumNative/1.6.3',
        },
        body: JSON.stringify({ id: start.id, token: token ?? start.token, verifier, code }),
      }),
    )
    expect([collected.status, collected.headers.getSetCookie().some((value) => value.includes('session_token='))]).toEqual([400, false])
    expect(events.at(-1)?.properties).toEqual({
      outcome: 'refused',
      reason: 'exchange_refused',
      platform: 'android',
      app_version: '1.6.3',
    })
  } finally {
    vi.unstubAllGlobals()
  }
})

it("keeps an iOS key only from an attestation of the server's nonce, which it spends", async () => {
  const auth = authFor(githubEnvironment, [], undefined, undefined, fakeAttestation())
  const nonce = String(await verifiedNonce(auth, 'ios'))
  const other = String(await verifiedNonce(auth, 'ios'))
  const register = (sent: string, attestation: string) =>
    nativePost(auth, '/native-auth-token/verified/key', { nonce: sent, keyId: 'install', attestation })
  expect([
    (await register(other, `attested:${nonce}`)).status,
    (await register(nonce, `attested:${nonce}`)).status,
    (await register(nonce, `attested:${nonce}`)).status,
  ]).toEqual([403, 200, 409])
})

it('answers a native callback the browser repeats with the answer it already gave', async () => {
  const events: AuthEvent[] = []
  const auth = authFor(githubEnvironment, [], events, undefined, fakeAttestation())
  // The provider holds its answer until the test lets it go, and redeems a code once, as GitHub does.
  let markAsked = () => {}
  let release = () => {}
  const asked = new Promise<void>((resolve) => (markAsked = resolve))
  const released = new Promise<void>((resolve) => (release = resolve))
  let redeemed = 0
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const requestUrl = new URL(input instanceof Request ? input.url : input)
    if (requestUrl.pathname === '/login/oauth/access_token') {
      redeemed += 1
      if (redeemed > 1) throw new Error('The code was already redeemed')
      markAsked()
      await released
      return Response.json({ access_token: 'github-test-token', token_type: 'bearer' })
    }
    if (requestUrl.pathname === '/user')
      return Response.json({ id: 9078, login: 'repeat', name: 'Repeat', email: 'native-repeat@example.com', avatar_url: null })
    if (requestUrl.pathname === '/user/emails')
      return Response.json([{ email: 'native-repeat@example.com', primary: true, verified: true }])
    throw new Error(`Unexpected OAuth request: ${requestUrl.origin}${requestUrl.pathname}`)
  })
  try {
    const verifier = randomBytes(32).toString('base64url')
    const post = (endpoint: string, body: unknown) =>
      auth.handler(
        new Request(`https://praetorium.gg/api/auth${endpoint}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'https://praetorium.gg' },
          body: JSON.stringify(body),
        }),
      )
    const { state, exchange } = await verifiedStart(auth, {
      action: 'sign-in',
      challenge: createHash('sha256').update(verifier).digest('base64url'),
      provider: 'github',
      next: '/rosters',
      requestSignUp: true,
    })
    const callback = `https://praetorium.gg/api/auth/callback/github?state=${encodeURIComponent(state)}&code=github-test-code`
    const answer = async () => (await auth.handler(new Request(callback))).headers.get('location')!
    const firstCall = answer()
    // The first copy has consumed the state and holds its marker while the provider answers; this copy finds the
    // state gone and waits. Letting the provider go after a few of its polls keeps the wait on its way either way.
    await asked
    const overlappingCall = answer()
    setTimeout(release, 600)
    const [first, overlapping] = await Promise.all([firstCall, overlappingCall])
    const repeated = await answer()
    const code = new URL(first).searchParams.get('code') ?? undefined
    const exchanged = await post('/native-auth-token/exchange', { ...exchange, verifier, code })
    const cookie = exchanged.headers
      .getSetCookie()
      .find((value) => value.includes('session_token='))
      ?.split(';')[0]
    const shell = cookie ? await auth.api.getSession({ headers: new Headers({ cookie }) }) : null
    expect({
      overlapping,
      repeated,
      shell: shell?.user.email,
      missing: events.filter((event) => event.event === 'oauth_callback_state_missing').map((event) => event.properties),
    }).toEqual({
      overlapping: first,
      repeated: first,
      shell: 'native-repeat@example.com',
      missing: [{ answered: true }, { answered: true }],
    })
  } finally {
    vi.unstubAllGlobals()
  }
})

it('tells a shell from before the verified one to update, and answers no start it kept through the custom scheme', async () => {
  const auth = authFor(githubEnvironment, [], undefined, undefined, fakeAttestation())
  const challenge = createHash('sha256').update(randomBytes(32).toString('base64url')).digest('base64url')
  const legacy = { action: 'sign-in', bridge: 3, challenge, provider: 'github', next: '/rosters' }
  const started = await auth.handler(
    new Request('https://praetorium.gg/api/auth/native-auth-token/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://praetorium.gg' },
      body: JSON.stringify(legacy),
    }),
  )
  // A start the server kept just before the cutover finds no way back to the custom scheme either.
  const state = randomBytes(24).toString('base64url')
  await (
    await auth.$context
  ).internalAdapter.createVerificationValue({
    identifier: `native-auth-state:${state}`,
    value: JSON.stringify({ ...legacy, codeVerifier: randomBytes(32).toString('base64url') }),
    expiresAt: new Date(Date.now() + 60_000),
  })
  const callback = await auth.handler(
    new Request(`https://praetorium.gg/api/auth/callback/github?state=${encodeURIComponent(state)}&code=github-test-code`),
  )
  expect([
    started.status,
    ((await started.json()) as { message?: string }).message,
    new URL(callback.headers.get('location') ?? '/', 'https://praetorium.gg').pathname.startsWith('/native-auth'),
  ]).toEqual([403, 'Update the app to sign in with a provider', false])
})

it('collects no answer kept before the cutover, which carries no https return code', async () => {
  const auth = authFor(githubEnvironment, [], undefined, undefined, fakeAttestation())
  const verifier = randomBytes(32).toString('base64url')
  const kept = { id: randomUUID(), token: randomBytes(32).toString('base64url') }
  await (
    await auth.$context
  ).internalAdapter.createVerificationValue({
    identifier: `native-auth:${kept.id}:${createHash('sha256').update(kept.token).digest('base64url')}`,
    value: JSON.stringify({
      action: 'sign-in',
      bridge: 3,
      challenge: createHash('sha256').update(verifier).digest('base64url'),
      provider: 'github',
      next: '/rosters',
      sessionToken: 'session-kept-before-the-cutover',
      userId: 'player-kept-before-the-cutover',
    }),
    expiresAt: new Date(Date.now() + 60_000),
  })
  // The WebView collects from the site's own origin.
  const collected = await auth.handler(
    new Request('https://praetorium.gg/api/auth/native-auth-token/exchange', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://praetorium.gg' },
      body: JSON.stringify({ ...kept, verifier }),
    }),
  )
  expect([collected.status, ((await collected.json()) as { message?: string }).message]).toEqual([400, 'Invalid token'])
})

it('signs the native shell in from an identity token a provider posts back', async () => {
  const auth = authFor(githubEnvironment, [], undefined, undefined, fakeAttestation())
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const key = { ...(await exportJWK(publicKey)), kid: 'native-test', alg: 'RS256' }
  const idToken = await new SignJWT({ sub: 'native-google', email: 'native-google@example.test', email_verified: true, name: 'Player' })
    .setProtectedHeader({ alg: 'RS256', kid: key.kid })
    .setIssuer('https://accounts.google.com')
    .setAudience('google-client')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey)
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.href === 'https://oauth2.googleapis.com/token')
      return Response.json({ access_token: 'test-token', token_type: 'bearer', expires_in: 3600, id_token: idToken })
    if (url.href === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [key] })
    throw new Error(`Unexpected OAuth request: ${url.href}`)
  })
  try {
    const verifier = randomBytes(32).toString('base64url')
    const json = { 'content-type': 'application/json', origin: 'https://praetorium.gg' }
    const { state, exchange: proof } = await verifiedStart(auth, {
      action: 'sign-in',
      challenge: createHash('sha256').update(verifier).digest('base64url'),
      provider: 'google',
      next: '/rosters',
    })
    // A provider that posts its answer, as Apple does, is sent on to the same address as a read.
    const posted = await auth.handler(
      new Request('https://praetorium.gg/api/auth/callback/google', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ state, code: 'test-code' }),
      }),
    )
    const answered = await auth.handler(new Request(posted.headers.get('location')!))
    const exchanged = await auth.handler(
      new Request('https://praetorium.gg/api/auth/native-auth-token/exchange', {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ ...proof, verifier, code: returnCode(answered) }),
      }),
    )
    const cookie = exchanged.headers
      .getSetCookie()
      .find((value) => value.includes('session_token='))!
      .split(';')[0]!
    expect((await auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.email).toBe('native-google@example.test')
  } finally {
    vi.unstubAllGlobals()
  }
})

it('refuses a sign-in on the site whose callback lost its state cookie', async () => {
  const auth = authFor(githubEnvironment)
  const start = await auth.handler(
    new Request('https://praetorium.gg/api/auth/sign-in/social', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://praetorium.gg' },
      body: JSON.stringify({ provider: 'github', callbackURL: '/rosters', errorCallbackURL: '/rosters' }),
    }),
  )
  const state = new URL(((await start.json()) as { url: string }).url).searchParams.get('state')!
  const callback = await auth.handler(
    new Request(`https://praetorium.gg/api/auth/callback/github?state=${encodeURIComponent(state)}&code=github-test-code`),
  )
  expect(new URL(callback.headers.get('location')!, 'https://praetorium.gg').searchParams.get('error')).toBe('state_mismatch')
})

it('still starts sign-in with the other configured providers', async () => {
  const auth = authFor(githubEnvironment)

  expect((await auth.api.signInSocial({ body: { provider: 'google', callbackURL: '/' } })).url).toMatch(
    /^https:\/\/accounts\.google\.com\//,
  )
})

async function playerWithGithub(email: string, githubId: string | null) {
  const auth = authFor(githubEnvironment)
  const created = await auth.api.signUpEmail({ body: { email, password: 'password1234', name: email } })
  if (githubId)
    await local.database.insert(account).values({
      id: randomUUID(),
      accountId: githubId,
      providerId: 'github',
      userId: created.user.id,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  return created.user.id
}

it('reads a linked public sponsorship', async () => {
  const accounts = new AccountRepository(local.database)
  const userId = await playerWithGithub('public-sponsor@example.com', '9001')
  await accounts.replaceGithubSponsors([{ githubId: '9001', public: true }])

  expect(await accounts.githubSponsorship(userId)).toBe('public')
})

it('reads a linked private sponsorship as private', async () => {
  const accounts = new AccountRepository(local.database)
  const userId = await playerWithGithub('private-sponsor@example.com', '9002')
  await accounts.replaceGithubSponsors([{ githubId: '9002', public: false }])

  expect(await accounts.githubSponsorship(userId)).toBe('private')
})

it('finds no sponsorship for a player who has not linked the sponsoring GitHub account', async () => {
  const accounts = new AccountRepository(local.database)
  const userId = await playerWithGithub('unlinked-sponsor@example.com', null)
  await accounts.replaceGithubSponsors([{ githubId: '9003', public: true }])

  expect(await accounts.githubSponsorship(userId)).toBeNull()
})

async function playerWithDiscord(email: string, discordId: string) {
  const userId = await playerWithGithub(email, null)
  await local.database
    .insert(account)
    .values({ id: randomUUID(), accountId: discordId, providerId: 'discord', userId, createdAt: new Date(), updatedAt: new Date() })
  return userId
}

it('reads Ko-fi support through the linked Discord account only until it expires', async () => {
  const accounts = new AccountRepository(local.database)
  const userId = await playerWithDiscord('kofi-supporter@example.com', '7001')
  await accounts.recordKofiSupporter({ discordId: '7001', public: true, paidAt: 0, expiresAt: 2_000 })

  expect([await accounts.kofiSupport(userId, 1_999), await accounts.kofiSupport(userId, 2_000)]).toEqual([
    { public: true, expiresAt: 2_000 },
    null,
  ])
})

it('keeps the later expiry when a newer, shorter Ko-fi payment arrives, and takes its visibility', async () => {
  const accounts = new AccountRepository(local.database)
  const userId = await playerWithDiscord('kofi-member@example.com', '7002')
  await accounts.recordKofiSupporter({ discordId: '7002', public: true, paidAt: 1_000, expiresAt: 5_000 })
  await accounts.recordKofiSupporter({ discordId: '7002', public: false, paidAt: 2_000, expiresAt: 3_000 })

  expect(await accounts.kofiSupport(userId, 0)).toEqual({ public: false, expiresAt: 5_000 })
})

it('keeps the visibility of the newer payment when Ko-fi delivers an older one late or again', async () => {
  const accounts = new AccountRepository(local.database)
  const userId = await playerWithDiscord('kofi-retry@example.com', '7004')
  await accounts.recordKofiSupporter({ discordId: '7004', public: false, paidAt: 2_000, expiresAt: 6_000 })
  await accounts.recordKofiSupporter({ discordId: '7004', public: true, paidAt: 1_000, expiresAt: 5_000 })

  expect(await accounts.kofiSupport(userId, 0)).toEqual({ public: false, expiresAt: 6_000 })
})

it('finds no Ko-fi support through a GitHub account with the same ID', async () => {
  const accounts = new AccountRepository(local.database)
  const userId = await playerWithGithub('kofi-github@example.com', '7003')
  await accounts.recordKofiSupporter({ discordId: '7003', public: true, paidAt: 0, expiresAt: 5_000 })

  expect(await accounts.kofiSupport(userId, 0)).toBeNull()
})

it('lists the Discord IDs of public supporters by either route, for the Discord role', async () => {
  const accounts = new AccountRepository(local.database)
  const publicSponsor = await playerWithDiscord('role-public-sponsor@example.com', '8001')
  const privateSponsor = await playerWithDiscord('role-private-sponsor@example.com', '8002')
  await playerWithDiscord('role-not-sponsor@example.com', '8003')
  for (const [userId, githubId] of [
    [publicSponsor, '8101'],
    [privateSponsor, '8102'],
  ] as const)
    await local.database
      .insert(account)
      .values({ id: randomUUID(), accountId: githubId, providerId: 'github', userId, createdAt: new Date(), updatedAt: new Date() })
  await accounts.replaceGithubSponsors([
    { githubId: '8101', public: true },
    { githubId: '8102', public: false },
  ])
  await accounts.recordKofiSupporter({ discordId: '8201', public: true, paidAt: 0, expiresAt: 2_000 })
  await accounts.recordKofiSupporter({ discordId: '8202', public: false, paidAt: 0, expiresAt: 2_000 })
  await accounts.recordKofiSupporter({ discordId: '8203', public: true, paidAt: 0, expiresAt: 1_000 })

  const ids = new Set(await accounts.publicSupporterDiscordIds(1_000))
  expect(['8001', '8002', '8003', '8201', '8202', '8203'].filter((id) => ids.has(id))).toEqual(['8001', '8201'])
})

it('keeps a Discord role grant another sync renewed after this one read it', async () => {
  const accounts = new AccountRepository(local.database)
  await accounts.recordDiscordSupporterGrant({ discordId: '8301', grantedAt: 1 })
  const read = (await accounts.discordSupporterGrants()).find((grant) => grant.discordId === '8301')
  await accounts.recordDiscordSupporterGrant({ discordId: '8301', grantedAt: 2 })
  await accounts.forgetDiscordSupporterGrant(read!)

  expect((await accounts.discordSupporterGrants()).filter((grant) => grant.discordId === '8301')).toEqual([
    { discordId: '8301', grantedAt: 2 },
  ])
})

it('recognizes administrators without depending on their GitHub link', async () => {
  const accounts = new AccountRepository(local.database)
  const admin = await playerWithGithub('badge-admin@example.com', null)
  const player = await playerWithGithub('badge-player@example.com', '9007')
  await local.database.update(user).set({ role: 'admin' }).where(eq(user.id, admin))

  expect(await Promise.all([admin, player].map((id) => accounts.isAdmin(id)))).toEqual([true, false])
})

it('drops a sponsorship GitHub no longer lists', async () => {
  const accounts = new AccountRepository(local.database)
  const userId = await playerWithGithub('lapsed-sponsor@example.com', '9004')
  await accounts.replaceGithubSponsors([{ githubId: '9004', public: true }])
  await accounts.replaceGithubSponsors([{ githubId: '9999', public: true }])

  expect(await accounts.githubSponsorship(userId)).toBeNull()
})

it('counts a linked GitHub account as a sign-in method', async () => {
  const accounts = new AccountRepository(local.database)
  const userId = await playerWithGithub('only-password@example.com', '9005')

  expect(await accounts.unlinkAccount(userId, 'credential', ['credential', 'github'])).toMatchObject({ status: 'removed' })
})

it('shows a linked GitHub account among sign-in methods for administrators', async () => {
  const accounts = new AccountRepository(local.database)
  const userId = await playerWithGithub('admin-listed-sponsor@example.com', '9006')

  const { users } = await accounts.adminUserRows({ query: 'admin-listed-sponsor@example.com' }, [])

  expect(users.find((row) => row.id === userId)?.signInMethods.map((method) => method.providerId)).toEqual(['credential', 'github'])
})

it('captures confirmed email account creation once and distinguishes later sign-ins', async () => {
  const events: AuthEvent[] = []
  const auth = authFor(githubEnvironment, [], events)
  const body = { email: 'analytics-email@example.test', password: 'password1234', name: 'Player' }
  const created = await auth.api.signUpEmail({ body })
  await expect(auth.api.signInEmail({ body: { ...body, password: 'wrong-password' } })).rejects.toThrow()
  await auth.api.signInEmail({ body })
  expect(events).toEqual([
    { userId: created.user.id, event: 'account_created', properties: { method: 'email' } },
    { userId: created.user.id, event: 'account_signed_in', properties: { method: 'email' } },
  ])
})

it('does not count a password challenge as a sign-in before two-factor verification', async () => {
  const events: AuthEvent[] = []
  const auth = authFor(githubEnvironment, [], events)
  const body = { email: 'analytics-two-factor@example.test', password: 'password1234', name: 'Player' }
  const created = await auth.api.signUpEmail({ body, returnHeaders: true })
  const headers = new Headers({ cookie: created.headers.get('set-cookie')!.split(';')[0]! })
  const enabled = await auth.api.enableTwoFactor({ body: { password: body.password }, headers })
  if (enabled.method !== 'totp') throw new Error('Expected authenticator setup')
  await local.database.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, created.response.user.id))
  events.length = 0
  const challenge = await auth.api.signInEmail({ body, returnHeaders: true })
  expect(events).toEqual([])
  const challengeHeaders = new Headers({
    cookie: challenge.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';')[0])
      .join('; '),
  })
  await auth.api.verifyBackupCode({ body: { code: enabled.backupCodes[0]! }, headers: challengeHeaders })
  expect(events).toEqual([{ userId: created.response.user.id, event: 'account_signed_in', properties: { method: 'two_factor' } }])
})

it('keeps authentication working when analytics capture fails', async () => {
  const events: AuthEvent[] = []
  vi.spyOn(events, 'push').mockImplementation(() => {
    throw new Error('Analytics unavailable')
  })
  const auth = authFor(githubEnvironment, [], events)
  const body = { email: 'analytics-unavailable@example.test', password: 'password1234', name: 'Player' }
  await auth.api.signUpEmail({ body })
  const signedIn = await auth.api.signInEmail({ body })
  expect(signedIn.user.email).toBe(body.email)
})

it.each(['github', 'google'])('captures actual %s account creation once, then sign-in when the same player returns', async (provider) => {
  const events: AuthEvent[] = []
  const auth = authFor(githubEnvironment, [], events)
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const key = { ...(await exportJWK(publicKey)), kid: 'analytics-test', alg: 'RS256' }
  const idToken = await new SignJWT({
    sub: 'analytics-google',
    email: 'analytics-google@example.test',
    email_verified: true,
    name: 'Player',
  })
    .setProtectedHeader({ alg: 'RS256', kid: key.kid })
    .setIssuer('https://accounts.google.com')
    .setAudience('google-client')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey)
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.href === 'https://oauth2.googleapis.com/token')
      return Response.json({ access_token: 'test-token', token_type: 'bearer', id_token: idToken })
    if (url.href === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [key] })
    if (url.pathname === '/login/oauth/access_token') return Response.json({ access_token: 'test-token', token_type: 'bearer' })
    if (url.pathname === '/user')
      return Response.json({ id: 91999, login: 'analytics', name: 'Player', email: 'analytics-social@example.test', avatar_url: null })
    if (url.pathname === '/user/emails') return Response.json([{ email: 'analytics-social@example.test', primary: true, verified: true }])
    throw new Error(`Unexpected OAuth request: ${url.pathname}`)
  })
  try {
    for (let visit = 0; visit < 2; visit++) {
      const start = await auth.handler(
        new Request('https://praetorium.gg/api/auth/sign-in/social', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: 'https://praetorium.gg' },
          body: JSON.stringify({ provider, callbackURL: '/rosters', requestSignUp: true }),
        }),
      )
      const { url } = (await start.json()) as { url: string }
      const state = new URL(url).searchParams.get('state')!
      const callback = await auth.handler(
        new Request(`https://praetorium.gg/api/auth/callback/${provider}?state=${encodeURIComponent(state)}&code=test-code`, {
          headers: { cookie: start.headers.get('set-cookie')?.split(';')[0] ?? '' },
        }),
      )
      expect(callback.headers.get('location')).toBe('/rosters')
    }
    expect(events.map(({ event, properties }) => ({ event, properties }))).toEqual([
      { event: 'account_created', properties: { method: provider } },
      { event: 'account_signed_in', properties: { method: provider } },
    ])
  } finally {
    vi.unstubAllGlobals()
  }
})

it('refuses consent for an app that is no longer registered as an expected refusal', async () => {
  const auth = authFor({ APP_URL: 'https://praetorium.gg', AUTH_RATE_LIMIT: 'off' })
  const signup = await auth.api.signUpEmail({
    body: { email: 'mcp-unknown@example.com', password: 'password1234', name: 'MCP player' },
    returnHeaders: true,
  })
  const cookie = signup.headers.get('set-cookie')?.split(';')[0] ?? ''
  const refusal = await consentClientName(auth, 'unregistered-client', new Headers({ cookie })).catch((error: unknown) => error)
  expect(refusal instanceof Response && [refusal.status, await refusal.text()]).toEqual([400, MCP_CONSENT_REFUSALS.unknown_client])
})
