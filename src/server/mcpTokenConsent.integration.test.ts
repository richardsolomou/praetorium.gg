import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { decodeJwt } from 'jose'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { oauthConsent, oauthRefreshToken } from '../db/oauthSchema'
import { freshDatabase } from '../db/testDatabase'
import { createAuth } from './auth'

// The MCP route reads its auth from the app; here that is a real auth on a fresh database.
const served = vi.hoisted(() => ({ auth: null as ReturnType<typeof createAuth> | null }))
vi.mock('./app', () => ({ app: () => ({ auth: served.auth }) }))

import { handleReferenceMcp } from './referenceMcp'

const origin = 'https://praetorium.gg'
const resource = `${origin}/mcp`
const redirectUri = 'https://client.example/callback'
let local: Awaited<ReturnType<typeof freshDatabase>>

beforeAll(async () => {
  local = await freshDatabase()
})

afterAll(() => local?.close())

afterEach(() => {
  vi.unstubAllGlobals()
})

function servedAuth() {
  const auth = createAuth(local.database, 'praetorium-mcp-token-secret', {
    environment: { APP_URL: origin, AUTH_RATE_LIMIT: 'off' },
    deleteUserData: async () => {},
    storeSocialAvatar: async () => null,
    updateProfile: async (data) => ({ ok: true, data }),
  })
  served.auth = auth
  // The route fetches the signing keys from the server's own JWKS endpoint.
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input)
    return auth.handler(new Request(new URL(url.pathname, origin)))
  })
  return auth
}

async function registerClient(auth: ReturnType<typeof createAuth>) {
  const registered = await auth.handler(
    new Request(`${origin}/api/auth/oauth2/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Reconnecting MCP',
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
    }),
  )
  return ((await registered.json()) as { client_id: string }).client_id
}

/** Approves the app for the signed-in player and returns the tokens the app gets. */
async function connect(auth: ReturnType<typeof createAuth>, cookie: string, clientId: string, scope = 'mcp:read offline_access') {
  const verifier = randomBytes(32).toString('base64url')
  const authorizeUrl = new URL(`${origin}/api/auth/oauth2/authorize`)
  for (const [key, value] of Object.entries({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    resource,
    state: 'state',
  }))
    authorizeUrl.searchParams.set(key, value)
  const authorize = await auth.handler(new Request(authorizeUrl, { headers: { cookie } }))
  const consentUrl = new URL(authorize.headers.get('location')!, origin)
  const consent = await auth.handler(
    new Request(`${origin}/api/auth/oauth2/consent`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ accept: true, oauth_query: consentUrl.search.slice(1) }),
    }),
  )
  const code = new URL(((await consent.json()) as { url: string }).url).searchParams.get('code')!
  const token = await auth.handler(
    new Request(`${origin}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
        resource,
      }),
    }),
  )
  return (await token.json()) as { access_token: string; refresh_token: string }
}

async function refresh(auth: ReturnType<typeof createAuth>, clientId: string, refreshToken: string) {
  const token = await refreshResponse(auth, clientId, refreshToken)
  return ((await token.json()) as { access_token: string }).access_token
}

function refreshResponse(auth: ReturnType<typeof createAuth>, clientId: string, refreshToken: string) {
  return auth.handler(
    new Request(`${origin}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken, resource }),
    }),
  )
}

/** Adds a second consent for the app, as two approvals at once can leave, newer than the first. */
async function addConsent(playerId: string, clientId: string, scopes: string[]) {
  const id = randomUUID()
  const later = new Date(Date.now() + 60_000)
  await local.database
    .insert(oauthConsent)
    .values({ id, clientId, userId: playerId, resources: [resource], scopes, createdAt: later, updatedAt: later })
  return id
}

async function signUp(auth: ReturnType<typeof createAuth>) {
  const email = `${randomUUID()}@example.com`
  const signup = await auth.api.signUpEmail({ body: { email, password: 'password1234', name: 'MCP player' }, returnHeaders: true })
  return { id: signup.response.user.id, email, cookie: signup.headers.get('set-cookie')!.split(';')[0]! }
}

/** The status the MCP route answers an app's `tools/list` with. */
async function mcpStatus(token: string) {
  const response = await handleReferenceMcp(
    new Request(resource, {
      method: 'POST',
      headers: {
        Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json',
        'MCP-Protocol-Version': '2025-06-18',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }),
  )
  return response.status
}

type Ending = (
  auth: ReturnType<typeof createAuth>,
  player: { id: string; email: string; cookie: string },
  clientId: string,
) => Promise<string>

const recoverAccount: Ending = async (auth, player) => {
  const token = randomUUID()
  await (
    await auth.$context
  ).internalAdapter.createVerificationValue({
    identifier: `reset-password:${token}`,
    value: player.id,
    expiresAt: new Date(Date.now() + 60_000),
  })
  await auth.api.resetPassword({ body: { newPassword: 'recovered-password', token } })
  const signedIn = await auth.api.signInEmail({
    body: { email: player.email, password: 'recovered-password' },
    returnHeaders: true,
  })
  return signedIn.headers.get('set-cookie')!.split(';')[0]!
}

const revokeApp: Ending = async (auth, player, clientId) => {
  const [consent] = await local.database
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .where(and(eq(oauthConsent.userId, player.id), eq(oauthConsent.clientId, clientId)))
  await auth.revokeMcpConsent(player.id, consent!.id)
  return player.cookie
}

it.each([
  ['recovering the unverified account', recoverAccount],
  ['revoking the app in Connected apps', revokeApp],
])('refuses an MCP access token once %s removes the consent that issued it, though the app reconnects', async (_, end) => {
  const auth = servedAuth()
  const clientId = await registerClient(auth)
  const player = await signUp(auth)
  const earlier = (await connect(auth, player.cookie, clientId)).access_token
  const beforeEnd = await mcpStatus(earlier)

  const cookie = await end(auth, player, clientId)
  const reconnected = (await connect(auth, cookie, clientId)).access_token

  expect({ beforeEnd, earlier: await mcpStatus(earlier), reconnected: await mcpStatus(reconnected) }).toEqual({
    beforeEnd: 200,
    earlier: 401,
    reconnected: 200,
  })
})

it('names the consent that covers a refreshed token, though a newer consent for the app lacks its scopes', async () => {
  const auth = servedAuth()
  const clientId = await registerClient(auth)
  const player = await signUp(auth)
  const managing = await connect(auth, player.cookie, clientId, 'mcp:read mcp:manage offline_access')
  const [consent] = await local.database
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .where(and(eq(oauthConsent.userId, player.id), eq(oauthConsent.clientId, clientId)))
  await addConsent(player.id, clientId, ['mcp:read', 'offline_access'])

  const refreshed = await refresh(auth, clientId, managing.refresh_token)

  expect({ consent: decodeJwt(refreshed).consent_id, status: await mcpStatus(refreshed) }).toEqual({ consent: consent!.id, status: 200 })
})

it('refuses an MCP access token that names no consent, such as one issued before tokens named theirs', async () => {
  const auth = servedAuth()
  const clientId = await registerClient(auth)
  const player = await signUp(auth)
  const { consent_id: consentId, ...claimless } = decodeJwt((await connect(auth, player.cookie, clientId)).access_token)
  const sign = async (payload: Record<string, unknown>) => (await auth.api.signJWT({ body: { payload } })).token

  expect({
    named: await mcpStatus(await sign({ ...claimless, consent_id: consentId })),
    claimless: await mcpStatus(await sign(claimless)),
  }).toEqual({
    named: 200,
    claimless: 401,
  })
})

it.each([
  ['the consent the tokens name', 'first'],
  ['the newer consent', 'newer'],
] as const)('ending %s ends both consents for the app and every token under either', async (_, ended) => {
  const auth = servedAuth()
  const clientId = await registerClient(auth)
  const player = await signUp(auth)
  const earlier = await connect(auth, player.cookie, clientId)
  const first = String(decodeJwt(earlier.access_token).consent_id)
  const newer = await addConsent(player.id, clientId, ['mcp:read', 'offline_access'])
  // A refresh replaces the refresh token, so the replacement is the one a revoke has to end.
  const rotated = (await (await refreshResponse(auth, clientId, earlier.refresh_token)).json()) as {
    access_token: string
    refresh_token: string
  }
  const refreshed = rotated.access_token
  const before = {
    refreshedNames: decodeJwt(refreshed).consent_id,
    earlier: await mcpStatus(earlier.access_token),
    refreshed: await mcpStatus(refreshed),
  }

  await auth.revokeMcpConsent(player.id, ended === 'first' ? first : newer)

  expect({
    before,
    earlier: await mcpStatus(earlier.access_token),
    refreshed: await mcpStatus(refreshed),
    refresh: (await refreshResponse(auth, clientId, rotated.refresh_token)).ok,
  }).toEqual({ before: { refreshedNames: first, earlier: 200, refreshed: 200 }, earlier: 401, refreshed: 401, refresh: false })
})

it('refuses a refresh once the consent its token was issued under is gone, though a newer consent for the app stands', async () => {
  const auth = servedAuth()
  const clientId = await registerClient(auth)
  const player = await signUp(auth)
  const issued = await connect(auth, player.cookie, clientId)
  await addConsent(player.id, clientId, ['mcp:read', 'offline_access'])
  await local.database.delete(oauthConsent).where(eq(oauthConsent.id, String(decodeJwt(issued.access_token).consent_id)))

  const refreshed = await refreshResponse(auth, clientId, issued.refresh_token)

  expect({ status: refreshed.status, error: ((await refreshed.json()) as { error?: string }).error }).toEqual({
    status: 400,
    error: 'invalid_grant',
  })
})

it('refuses a refresh once its consent no longer grants offline access, as approving the app again without it leaves', async () => {
  const auth = servedAuth()
  const clientId = await registerClient(auth)
  const player = await signUp(auth)
  const issued = await connect(auth, player.cookie, clientId)
  await local.database
    .update(oauthConsent)
    .set({ scopes: ['mcp:read'] })
    .where(eq(oauthConsent.id, String(decodeJwt(issued.access_token).consent_id)))

  expect((await refreshResponse(auth, clientId, issued.refresh_token)).status).toBe(400)
})

it('refuses a refresh token stored after an account recovery cleared the app, though the app is approved again', async () => {
  const auth = servedAuth()
  const clientId = await registerClient(auth)
  const player = await signUp(auth)
  const earlier = await connect(auth, player.cookie, clientId)
  const stored = await local.database.select().from(oauthRefreshToken).where(eq(oauthRefreshToken.userId, player.id))
  const cookie = await recoverAccount(auth, player, clientId)
  // A refresh that finishes alongside the recovery can store its new refresh token once the recovery has cleared the rest.
  await local.database.insert(oauthRefreshToken).values(stored.map((row) => ({ ...row, sessionId: null })))
  await connect(auth, cookie, clientId)

  const refreshed = await refreshResponse(auth, clientId, earlier.refresh_token)
  const { access_token: token } = (await refreshed.json()) as { access_token?: string }

  expect({ status: refreshed.status, mcp: token ? await mcpStatus(token) : null }).toEqual({ status: 400, mcp: null })
})

it("refuses Better Auth's own consent endpoints, which would end a consent and keep its tokens", async () => {
  const auth = servedAuth()
  const clientId = await registerClient(auth)
  const player = await signUp(auth)
  const { access_token: token } = await connect(auth, player.cookie, clientId)
  const id = String(decodeJwt(token).consent_id)
  const post = (path: string, body: object) =>
    auth.handler(
      new Request(`${origin}/api/auth/oauth2/${path}`, {
        method: 'POST',
        headers: { cookie: player.cookie, 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify(body),
      }),
    )

  expect({
    deleted: (await post('delete-consent', { id })).status,
    updated: (await post('update-consent', { id, update: { scopes: ['offline_access'] } })).status,
    token: await mcpStatus(token),
  }).toEqual({ deleted: 404, updated: 404, token: 200 })
})
