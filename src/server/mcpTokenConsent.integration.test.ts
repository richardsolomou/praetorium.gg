import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { decodeJwt } from 'jose'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { oauthConsent } from '../db/oauthSchema'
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
  const token = await auth.handler(
    new Request(`${origin}/api/auth/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken, resource }),
    }),
  )
  return ((await token.json()) as { access_token: string }).access_token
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
  // Two approvals at once can leave a second consent for the app, here a newer read-only one.
  const later = new Date(Date.now() + 60_000)
  await local.database.insert(oauthConsent).values({
    id: randomUUID(),
    clientId,
    userId: player.id,
    resources: [resource],
    scopes: ['mcp:read', 'offline_access'],
    createdAt: later,
    updatedAt: later,
  })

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
