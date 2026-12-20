import { hash } from 'node:crypto'
import { constantTimeEqual } from 'better-auth/crypto'
import { getAuthStateVerificationIdentifier, type AuthContext, type GenericEndpointContext } from 'better-auth'
import { createAuthEndpoint, createAuthMiddleware, getSessionFromCtx, isAPIError } from 'better-auth/api'
import { setSessionCookie } from 'better-auth/cookies'
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto'
import { generateIdTokenNonce, getOAuthCallbackPath, handleOAuthUserInfo, linkOAuthAccount } from 'better-auth/oauth2'
import { nativePlatform, type NativePlatform } from './nativeSocialSignIn'
import { isSameOriginRequest } from './origins'
import { randomToken } from './random'
import { z } from 'zod'
import { SOCIAL_PROVIDERS } from '../authConfig'
import { NATIVE_AUTH_ERROR_QUERY, NATIVE_AUTH_SUCCESS_QUERY, PKCE_VALUE } from '../contracts/nativeAuth'

const EXCHANGE_MINUTES = 3
const NULL_ORIGIN_ENDPOINTS = new Set(['/native-auth-token/exchange', '/native-auth-token/consume'])
// Each of these signs its caller in or links a sign-in to them from a token alone, so no other site may post one.
const SAME_ORIGIN_ENDPOINTS = new Set([...NULL_ORIGIN_ENDPOINTS, '/one-time-token/verify'])
const PROVIDER_MINUTES = 10
/** How long a browser that repeats the provider's callback is given the answer again; shorter than the exchange lives. */
const ANSWER_MINUTES = 2
/** How long a repeated callback waits for the first one, still asking the provider, to leave its answer. */
const ANSWER_WAIT_MS = 5000
/** How long an 'answering' marker outlives a callback that died before clearing it. */
const MARKER_SECONDS = 30
const ANSWER_POLL_MS = 250
const exchangeBody = z.object({
  id: z.string().min(32).max(128),
  token: z.string().min(32).max(128),
  verifier: z.string().regex(PKCE_VALUE),
  navigation: z.literal('1').optional(),
})
const asked = z.object({
  action: z.enum(['link', 'sign-in']),
  challenge: z.string().regex(PKCE_VALUE),
  provider: z.enum(SOCIAL_PROVIDERS),
  next: z
    .string()
    .min(1)
    .max(2048)
    .refine((value) => {
      try {
        const origin = new URL('https://praetorium.gg')
        const parsed = new URL(value, origin)
        return (
          value.startsWith('/') &&
          parsed.origin === origin.origin &&
          !parsed.searchParams.has(NATIVE_AUTH_SUCCESS_QUERY) &&
          !parsed.searchParams.has(NATIVE_AUTH_ERROR_QUERY)
        )
      } catch {
        return false
      }
    }),
})

const startBody = asked.extend({ bridge: z.union([z.literal(2), z.literal(3)]), requestSignUp: z.boolean().optional() })

/**
 * What the browser the shell opened leaves for that shell, and never keeps itself: anyone can send an address that
 * opens that browser, so it is never signed in and links nothing. Only the shell that asked holds the verifier.
 */
const exchangeRecordSchema = z.union([
  /** A session the provider's sign-in created, for the shell's WebView to take. */
  asked.extend({ action: z.literal('sign-in'), sessionToken: z.string().min(1), userId: z.string().min(1) }),
  /** Proof of who signed in to the provider, for the shell, signed in itself, to link to its own account. */
  asked.extend({ action: z.literal('link'), proof: z.string().min(1) }),
])
type ExchangeRecord = z.infer<typeof exchangeRecordSchema>

const startedSchema = startBody.extend({ codeVerifier: z.string(), idTokenNonce: z.string().optional() })
type Started = z.infer<typeof startedSchema>
const startedIdentifier = (state: string) => `native-auth-state:${state}`
const proofSchema = z.object({
  account: z.record(z.string(), z.unknown()),
  userInfo: z.record(z.string(), z.unknown()),
  profile: z.record(z.string(), z.unknown()),
  scopes: z.array(z.string()).optional(),
})

/** Where the browser returns to the page that hands the shell its answer; the answer rides in the fragment, which no server logs. */
function pageReturn(baseURL: string, started: Started, answer: { id: string; token: string } | { error: string }) {
  const page = new URL('/native-auth', baseURL)
  page.search = new URLSearchParams({
    action: started.action,
    bridge: String(started.bridge),
    challenge: started.challenge,
    complete: 'true',
    next: started.next,
    provider: started.provider,
    ...('error' in answer ? { error: answer.error } : {}),
  }).toString()
  if ('id' in answer) page.hash = new URLSearchParams(answer).toString()
  return page.toString()
}

type Options = {
  /** Called once a provider sign-in the shell asked for has a session, since no later hook sees one made here. */
  signedIn?: (context: GenericEndpointContext, userId: string) => Promise<void>
  /**
   * Called when a provider callback carries a state nothing waits for any more: `answered` when it repeated a callback
   * the shell's answer was kept for, and otherwise it goes on to fail the site's own state check.
   */
  stateMissing?: (answered: boolean) => void | Promise<void>
  /** The apps whose provider sign-in is switched off: refused when it starts and when the WebView collects it. */
  off?: ReadonlySet<NativePlatform>
}

/**
 * Where a callback's answer is kept, under the state and the provider's code together: the state alone shows in the
 * provider's address, but only the browser the provider sent back holds the code. A callback without a code keeps
 * nothing, since its state alone would then fetch the answer and the destination it names.
 */
const answerKey = (state: string, code: unknown) =>
  typeof code === 'string' && code ? hash('sha256', `${state}\0${code}`, 'base64url') : null
const answeredIdentifier = (key: string) => `native-auth-answer:${key}`
/** Marks a callback still asking the provider, so only a repeat of one waits for its answer. */
const answeringIdentifier = (key: string) => `native-auth-answering:${key}`
/** The one poll per callback on this server, however many times the browser repeats it, and when it may stop. */
const waits = new Map<string, { answer: Promise<string | null>; deadline: number }>()

async function keptAnswer(context: GenericEndpointContext, key: string) {
  const kept = await context.context.internalAdapter.findVerificationValue(answeredIdentifier(key))
  if (!kept || kept.expiresAt <= new Date()) return null
  return symmetricDecrypt({ key: context.context.secret, data: kept.value })
}

/** Waits while the callback that holds the marker is still asking the provider, and ends once it clears it. */
async function awaitAnswer(context: GenericEndpointContext, key: string, deadline: () => number) {
  for (;;) {
    const answer = await keptAnswer(context, key)
    // The answer may have been kept while that read was on its way back, so the wait ends only on a read that started
    // after the deadline, and a copy that joined meanwhile has moved the deadline on.
    if (answer || Date.now() >= deadline()) {
      const askedAt = Date.now()
      const last = answer ?? (await keptAnswer(context, key))
      // Only a read asked after the latest deadline may end the wait empty, so no copy's last moment is skipped.
      if (last || askedAt >= deadline()) return last
      continue
    }
    const marker = await context.context.internalAdapter.findVerificationValue(answeringIdentifier(key))
    // The answer is kept before the marker is cleared, so one more read after the marker is gone cannot miss it.
    if (!marker || marker.expiresAt <= new Date()) return keptAnswer(context, key)
    await new Promise((resolve) => setTimeout(resolve, ANSWER_POLL_MS))
  }
}

/**
 * Polls once per callback on this server and runs until the latest copy's deadline, while each copy stops at its own:
 * at five seconds it takes one fresh read and ends, whatever later copies still wait for.
 */
async function waitForAnswer(context: GenericEndpointContext, key: string) {
  const deadline = Date.now() + ANSWER_WAIT_MS
  let wait = waits.get(key)
  if (wait) wait.deadline = Math.max(wait.deadline, deadline)
  else {
    const started = { deadline, answer: Promise.resolve<string | null>(null) }
    started.answer = awaitAnswer(context, key, () => started.deadline).finally(() => waits.delete(key))
    waits.set(key, started)
    wait = started
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const ownDeadline = new Promise<'deadline'>((resolve) => (timer = setTimeout(() => resolve('deadline'), deadline - Date.now())))
  try {
    const answer = await Promise.race([wait.answer, ownDeadline])
    if (answer !== 'deadline') return answer
    // This copy's own last read races the shared poll: whichever finds the answer first ends it, and a read that fails,
    // stalls or comes back empty never hides an answer the poll already has.
    const own = keptAnswer(context, key).catch(() => null)
    const shared = wait.answer.catch(() => null)
    const first = await Promise.race([own, shared.then((found) => found ?? own)])
    return first ?? (await Promise.race([shared, Promise.resolve(null)]))
  } finally {
    clearTimeout(timer)
  }
}

/** The answer kept for a callback whose state is gone, or null when there is none, after waiting for one in flight. */
async function repeatedAnswer(context: GenericEndpointContext, key: string | null, options: Options) {
  let answer: string | null = null
  try {
    if (key) answer = await waitForAnswer(context, key)
  } catch (error) {
    // A lookup that fails leaves the callback unanswered like any other, so the capture below still counts it.
    context.context.logger.error('Native callback answer lookup failed', error)
  }
  try {
    await options.stateMissing?.(Boolean(answer))
  } catch (error) {
    context.context.logger.error('Native callback analytics capture failed', error)
  }
  return answer
}

/**
 * The provider's answer to what the shell started, or the answer it was already given when the browser repeats the
 * callback, or null for a callback the site started or nobody did. A sign-in gets its session and a link its proof,
 * each stored for the shell to collect; this browser is given neither.
 *
 * The answer is kept for a short while, so a browser that sends the same callback again, as an Android system browser
 * can, is sent to the same page instead of failing on the state the first one consumed. It carries the exchange token,
 * so it is stored encrypted; collecting a sign-in from it still needs the verifier only the shell holds.
 */
async function answerShell(context: GenericEndpointContext, state: string, options: Options) {
  const internal = context.context.internalAdapter
  const key = answerKey(state, context.query?.code)
  // A read first, so only a callback the shell started marks itself, and it does so before the state is gone: a repeat
  // that finds no state then always finds the marker or the answer.
  const pending = await internal.findVerificationValue(startedIdentifier(state))
  if (!pending || pending.expiresAt <= new Date()) {
    // The site's own sign-ins go straight on to Better Auth, which checks their state and cookie itself.
    const site = await internal.findVerificationValue(getAuthStateVerificationIdentifier(state))
    if (site && site.expiresAt > new Date()) return null
    return repeatedAnswer(context, key, options)
  }
  // Keeping the answer only serves a repeat, so a failure to keep it never fails this callback.
  const keep = async (work: () => Promise<unknown>) => {
    try {
      await work()
    } catch (error) {
      context.context.logger.error('Native provider answer could not be kept', error)
    }
  }
  if (key) {
    const expiresAt = new Date(Date.now() + MARKER_SECONDS * 1000)
    await keep(() => internal.createVerificationValue({ identifier: answeringIdentifier(key), value: '{}', expiresAt }))
  }
  // Only the copy that consumed the state clears the marker, or a later one that already read the answer, so no copy
  // ends another's wait while the first is still asking the provider; a marker nobody clears dies within its expiry.
  let clear = false
  try {
    const stored = await internal.consumeVerificationValue(startedIdentifier(state))
    clear = Boolean(stored)
    const started = stored && stored.expiresAt > new Date() ? startedSchema.safeParse(JSON.parse(stored.value)).data : undefined
    if (!started) {
      const answer = await repeatedAnswer(context, key, options)
      clear ||= Boolean(answer)
      return answer
    }
    const answer = await answerStarted(context, started, options)
    if (key) {
      const expiresAt = new Date(Date.now() + ANSWER_MINUTES * 60 * 1000)
      await keep(async () => {
        const value = await symmetricEncrypt({ key: context.context.secret, data: answer })
        await internal.createVerificationValue({ identifier: answeredIdentifier(key), value, expiresAt })
      })
    }
    return answer
  } finally {
    if (key && clear) await keep(() => internal.deleteVerificationByIdentifier(answeringIdentifier(key)))
  }
}

async function answerStarted(context: GenericEndpointContext, started: Started, options: Options) {
  const back = (answer: Parameters<typeof pageReturn>[2]) => pageReturn(context.context.baseURL, started, answer)
  const query = z
    .object({ code: z.string().optional(), device_id: z.string().optional(), user: z.string().optional() })
    .parse(context.query)
  const provider = context.context.socialProviders.find((candidate) => candidate.id === started.provider)
  if (!provider || !query.code) return back({ error: 'provider_refused' })
  try {
    const tokens = await provider.validateAuthorizationCode({
      code: query.code,
      codeVerifier: started.codeVerifier,
      deviceId: query.device_id,
      redirectURI: `${context.context.baseURL}${getOAuthCallbackPath(provider)}`,
    })
    const user = z
      .string()
      .transform((value) => JSON.parse(value) as unknown)
      .safeParse(query.user).data
    const result = tokens && (await provider.getUserInfo({ ...tokens, expectedIdTokenNonce: started.idTokenNonce, user } as never))
    if (!tokens || !result?.user) return back({ error: 'provider_refused' })
    const accountId = String(await provider.accountSubject({ tokens, profile: result.data })).trim()
    // Better Auth's own callback refuses a subject that is no identity at all.
    if (!accountId || accountId === 'undefined' || accountId === 'null') return back({ error: 'provider_refused' })
    const account = { providerId: provider.id, accountId, ...tokens, scope: tokens.scopes?.join(',') }
    const { action: _action, bridge: _bridge, codeVerifier: _codeVerifier, idTokenNonce: _nonce, requestSignUp, ...shell } = started
    let record: ExchangeRecord
    if (started.action === 'link') {
      const proof: z.input<typeof proofSchema> = { account, userInfo: result.user, profile: { ...result.data }, scopes: tokens.scopes }
      // The provider's tokens rest here until the shell collects them.
      record = { ...shell, action: 'link', proof: await symmetricEncrypt({ key: context.context.secret, data: JSON.stringify(proof) }) }
    } else {
      if (!result.user.email) return back({ error: 'email_not_found' })
      const signedIn = await handleOAuthUserInfo(context, {
        userInfo: { ...result.user, id: accountId, email: result.user.email, name: result.user.name || '' },
        account,
        callbackURL: started.next,
        disableSignUp: (provider.disableImplicitSignUp && !requestSignUp) || provider.options?.disableSignUp,
        overrideUserInfo: provider.options?.overrideUserInfoOnSignIn,
        source: { method: 'oauth', oauth: { providerId: provider.id, profile: { ...result.data } } },
      })
      if (signedIn.error || !signedIn.data) return back({ error: (signedIn.error ?? 'provider_refused').split(' ').join('_') })
      record = { ...shell, action: 'sign-in', sessionToken: signedIn.data.session.token, userId: signedIn.data.user.id }
      await options.signedIn?.(context, signedIn.data.user.id)
    }
    const id = randomToken(24)
    const token = randomToken(32)
    await context.context.internalAdapter.createVerificationValue({
      identifier: exchangeIdentifier(id, token),
      value: JSON.stringify(record),
      expiresAt: new Date(Date.now() + EXCHANGE_MINUTES * 60 * 1000),
    })
    return back({ id, token })
  } catch (error) {
    if (isAPIError(error) && typeof error.body?.code === 'string') return back({ error: error.body.code })
    context.context.logger.error('Native provider answer failed', error)
    return back({ error: 'provider_refused' })
  }
}

/** Links the proven identity to whoever the shell is signed in as, by the rules a link started on the site follows. */
async function linkProof(context: GenericEndpointContext, record: Extract<ExchangeRecord, { action: 'link' }>) {
  const session = await getSessionFromCtx(context)
  if (!session) return 'Sign in before linking a provider'
  const proof = proofSchema.parse(JSON.parse(await symmetricDecrypt({ key: context.context.secret, data: record.proof })))
  const account = Object.fromEntries(
    Object.entries(proof.account).map(([key, value]) => [
      key,
      key.endsWith('ExpiresAt') && typeof value === 'string' ? new Date(value) : value,
    ]),
  )
  const linked = await linkOAuthAccount(context, {
    link: { userId: session.user.id, email: session.user.email },
    userInfo: proof.userInfo,
    account,
    profile: proof.profile,
    scopes: proof.scopes,
  } as never)
  return linked.linked ? null : linked.error.message || linked.error.code
}

function exchangeIdentifier(id: string, token: string) {
  const digest = hash('sha256', token, 'base64url')
  return `native-auth:${id}:${digest}`
}

const hasChallenge = (record: ExchangeRecord, verifier: string) =>
  constantTimeEqual(hash('sha256', verifier, 'base64url'), record.challenge)

function exchangeRecord(value: string) {
  try {
    const parsed = exchangeRecordSchema.safeParse(JSON.parse(value))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * The request an exchange or its consumption is answered from, or the refusal of one another site sent. A WebView posts
 * the form without an origin, which is filled in here; a browser still says when a form came from somewhere else, and
 * such a form would sign its visitor in to whichever account the sender holds a proof for.
 */
export function nativeAuthProofRequest(request: Request, baseURL: string) {
  if (request.method !== 'POST') return request
  const base = new URL(baseURL)
  const basePath = base.pathname.replace(/\/+$/, '')
  const pathname = new URL(request.url).pathname.replace(/\/+$/, '')
  const endpoint = pathname.startsWith(`${basePath}/`) ? pathname.slice(basePath.length) : pathname
  if (!SAME_ORIGIN_ENDPOINTS.has(endpoint)) return request
  const origin = request.headers.get('origin')
  const site = request.headers.get('sec-fetch-site')
  const named = origin && origin !== 'null'
  // WKWebView posts the shell's exchange with a `null` Origin and `Sec-Fetch-Site: same-origin` (iOS 16.4, the app's
  // oldest, added Fetch Metadata). An older browser posts another site's form with no origin and no Fetch Metadata, so
  // such a post must carry a Referer, which only this application's own pages send (`Referrer-Policy: same-origin`).
  const foreign = named
    ? !isSameOriginRequest(request)
    : site
      ? site !== 'same-origin'
      : !isSameOriginRequest(request, { allowReferer: true })
  if (foreign) return new Response('cross-site request rejected', { status: 403 })
  if (named || !NULL_ORIGIN_ENDPOINTS.has(endpoint)) return request
  const headers = new Headers(request.headers)
  headers.set('origin', base.origin)
  const init = { method: request.method, headers, body: request.body, duplex: 'half' as const, signal: request.signal }
  return new Request(request.url, init)
}

export function nativeAuthToken(options: Options = {}) {
  const switchedOff = (context: GenericEndpointContext) =>
    options.off?.has(nativePlatform(context.headers?.get('user-agent') ?? null)) ?? false
  return {
    id: 'praetorium-native-auth-token',
    onRequest: async (request: Request, context: AuthContext) => {
      const normalized = nativeAuthProofRequest(request, context.baseURL)
      if (normalized instanceof Response) return { response: normalized }
      if (normalized !== request) return { request: normalized }
    },
    hooks: {
      before: [
        {
          matcher: (context: { path?: string; method?: string }) =>
            Boolean(context.path?.startsWith('/callback/')) && context.method === 'GET',
          handler: createAuthMiddleware(async (context) => {
            const state: unknown = context.query?.state
            const answer = typeof state === 'string' ? await answerShell(context, state, options) : null
            if (answer) throw context.redirect(answer)
          }),
        },
      ],
    },
    endpoints: {
      startNativeAuth: createAuthEndpoint('/native-auth-token/start', { method: 'POST', body: startBody }, async (context) => {
        if (switchedOff(context)) throw context.error('FORBIDDEN', { message: 'Native sign-in is switched off' })
        const provider = context.context.socialProviders.find((candidate) => candidate.id === context.body.provider)
        if (!provider) throw context.error('BAD_REQUEST', { message: 'Provider is not available' })
        const state = randomToken(32)
        const codeVerifier = randomToken(64)
        const idTokenNonce = generateIdTokenNonce(provider)
        await context.context.internalAdapter.createVerificationValue({
          identifier: startedIdentifier(state),
          value: JSON.stringify({ ...context.body, codeVerifier, idTokenNonce } satisfies Started),
          expiresAt: new Date(Date.now() + PROVIDER_MINUTES * 60 * 1000),
        })
        const url = await provider.createAuthorizationURL({
          state,
          codeVerifier,
          idTokenNonce,
          redirectURI: `${context.context.baseURL}${getOAuthCallbackPath(provider)}`,
        })
        return context.json({ url: url.toString() })
      }),
      exchangeNativeAuthToken: createAuthEndpoint(
        '/native-auth-token/exchange',
        {
          method: 'POST',
          body: exchangeBody,
          metadata: { allowedMediaTypes: ['application/json', 'application/x-www-form-urlencoded'] },
        },
        async (context) => {
          const terminal = (message: string) => {
            if (context.body.navigation !== '1') return context.error('BAD_REQUEST', { message })
            const destination = new URL('/sign-in', context.context.baseURL || 'https://praetorium.gg')
            destination.searchParams.set(NATIVE_AUTH_ERROR_QUERY, context.body.id)
            context.setHeader('cache-control', 'no-store')
            return context.redirect(destination.toString())
          }
          if (switchedOff(context)) throw terminal('Native sign-in is switched off')
          const exchange = await context.context.internalAdapter.findVerificationValue(
            exchangeIdentifier(context.body.id, context.body.token),
          )
          if (!exchange || exchange.expiresAt <= new Date()) throw terminal('Invalid token')
          const record = exchangeRecord(exchange.value)
          if (!record || !hasChallenge(record, context.body.verifier)) throw terminal('Invalid token')
          if (record.action === 'link') {
            const refusal = await linkProof(context, record)
            if (refusal) throw terminal(refusal)
          } else {
            const session = await context.context.internalAdapter.findSession(record.sessionToken)
            if (!session || session.session.userId !== record.userId || session.session.expiresAt <= new Date()) {
              throw terminal('Session not found')
            }
            const accounts = await context.context.internalAdapter.findAccounts(record.userId)
            if (!accounts.some((account) => account.providerId === record.provider)) {
              throw terminal('Provider is not linked')
            }
            await setSessionCookie(context, session)
          }
          if (context.body.navigation !== '1') {
            return context.json({ id: context.body.id, action: record.action, provider: record.provider, next: record.next })
          }
          const destination = new URL(record.next, context.context.baseURL || 'https://praetorium.gg')
          destination.searchParams.set(NATIVE_AUTH_SUCCESS_QUERY, context.body.id)
          context.setHeader('cache-control', 'no-store')
          throw context.redirect(destination.toString())
        },
      ),
      consumeNativeAuthToken: createAuthEndpoint('/native-auth-token/consume', { method: 'POST', body: exchangeBody }, async (context) => {
        const identifier = exchangeIdentifier(context.body.id, context.body.token)
        const exchange = await context.context.internalAdapter.findVerificationValue(identifier)
        if (!exchange || exchange.expiresAt <= new Date()) throw context.error('BAD_REQUEST', { message: 'Invalid token' })
        const record = exchangeRecord(exchange.value)
        if (!record || !hasChallenge(record, context.body.verifier)) throw context.error('BAD_REQUEST', { message: 'Invalid token' })
        await context.context.internalAdapter.consumeVerificationValue(identifier)
        return context.json({ ok: true })
      }),
    },
  }
}
