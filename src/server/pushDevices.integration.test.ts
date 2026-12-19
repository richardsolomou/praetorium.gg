import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { session, user } from '../db/authSchema'
import { achievementChecks, pushTokens } from '../db/schema'
import { freshDatabase } from '../db/testDatabase'
import { SIGN_IN_REQUIRED } from '../core/session'
import type { PushPlatform } from '../core/notificationConfig'
import { createAuth } from './auth'
import { AccountRepository } from './accountRepository'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { PreferencesService } from './services/preferencesService'

const { instance } = vi.hoisted(() => {
  const current: { current: unknown } = { current: null }
  return { instance: current }
})
vi.mock('./app', () => ({ app: () => instance.current }))

const { deviceAccess } = await vi.importActual<typeof import('./app')>('./app')

const { registerPushDeviceRequest, registerWebPushRequest, unregisterPushDeviceRequest } = await import('./pushDevices')
const { currentUser } = await import('./playerSession')

const ORIGIN = 'http://localhost'
const SERVER_FUNCTION = `${ORIGIN}/_serverFn/registerPushDevice`
const DEVICE = { token: 'ExponentPushToken[webview-device]', platform: 'ios' as const }

let local: Awaited<ReturnType<typeof freshDatabase>>
let auth: ReturnType<typeof createAuth>
let operator: ProductOperator
let cookie: string
let playerId: string
let email: string
let administrator: Headers

const register = (sessionCookie = cookie, device: { token: string; platform: PushPlatform } = DEVICE) =>
  registerPushDeviceRequest(new Request(SERVER_FUNCTION, { method: 'POST', headers: webViewHeaders(ORIGIN, sessionCookie) }), device)

/** The devices a notice for the player would go to now. */
async function targets(userId = playerId) {
  return (await operator.pushTargets([userId])).map((target) => target.token)
}

async function signUp(name: string) {
  const address = `${name.toLowerCase()}-${randomUUID()}@example.com`
  const signedUp = await auth.api.signUpEmail({ body: { email: address, password: 'password1234', name }, returnHeaders: true })
  return { id: signedUp.response.user.id, email: address, cookie: cookieOf(signedUp.headers) }
}

function cookieOf(...responses: Headers[]) {
  const jar = new Map<string, string>()
  for (const pair of responses.flatMap((headers) => headers.getSetCookie().map((value) => value.split(';')[0] ?? ''))) {
    const [name, value] = pair.split(/=(.*)/s)
    if (name && value !== undefined) jar.set(name, value)
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
}

function webViewHeaders(origin: string | null, sessionCookie = cookie) {
  const headers = new Headers({ cookie: sessionCookie, 'content-type': 'application/json', 'user-agent': 'PraetoriumNative/1.3.0' })
  if (origin !== null) headers.set('origin', origin)
  return headers
}

const authWith = (hooks: Pick<Parameters<typeof createAuth>[2], 'forgetSession' | 'endStandingAccess' | 'disconnectUser'>) =>
  createAuth(local.database, 'praetorium-push-device-test-secret', {
    environment: { APP_URL: ORIGIN, AUTH_RATE_LIMIT: 'off' },
    deleteUserData: async () => {},
    ...hooks,
    storeSocialAvatar: async () => null,
    updateProfile: async (data) => ({ ok: true, data }),
  })

/** How many times the player's medals were due a recheck, which forgetting a device asks for. */
const rechecks = async (userId: string) =>
  (await local.database.select().from(achievementChecks).where(eq(achievementChecks.userId, userId)))[0]?.revision ?? 0n

describe.skipIf(!process.env.DATABASE_URL)('push device registration from the WebView', () => {
  beforeAll(async () => {
    local = await freshDatabase()
    operator = new ProductOperator(local.database)
    auth = authWith(deviceAccess(operator))
    const credentials = { email: `admin-${randomUUID()}@example.com`, password: 'password1234' }
    const admin = await auth.api.signUpEmail({ body: { ...credentials, name: 'Admin' } })
    await local.database.update(user).set({ role: 'admin' }).where(eq(user.id, admin.user.id))
    administrator = (await auth.api.signInEmail({ body: credentials, returnHeaders: true })).headers
  })

  afterAll(() => local?.close())

  beforeEach(async () => {
    const repository = new ProductRepository(new AccountRepository(local.database), operator)
    instance.current = { auth, service: { preferencesService: new PreferencesService(repository, Date.now) }, repository }
    ;({ id: playerId, email, cookie } = await signUp('Native'))
  })

  it('registers the device for the signed-in account', async () => {
    await register()
    expect(await targets()).toEqual([DEVICE.token])
  })

  it('refuses a request whose cookie belongs to a session that has ended', async () => {
    const stale = cookie
    await auth.api.signOut({ headers: new Headers({ cookie }) })
    await expect(
      registerPushDeviceRequest(new Request(SERVER_FUNCTION, { method: 'POST', headers: webViewHeaders(ORIGIN, stale) }), DEVICE),
    ).rejects.toThrow(SIGN_IN_REQUIRED)
    expect(await targets()).toEqual([])
  })

  it('reads the signed-in player from the session cookie, and no one once that session has ended', async () => {
    const request = () => new Request(SERVER_FUNCTION, { headers: webViewHeaders(ORIGIN) })
    expect((await currentUser(request()))?.id).toBe(playerId)
    await auth.api.signOut({ headers: new Headers({ cookie }) })
    expect(await currentUser(request())).toBeNull()
  })

  it('refuses to bind a browser for a session that has ended', async () => {
    await auth.api.signOut({ headers: new Headers({ cookie }) })
    const subscription = { endpoint: `https://fcm.googleapis.com/fcm/send/${playerId}`, p256dh: `B${'a'.repeat(86)}`, auth: 'b'.repeat(22) }
    await expect(
      registerWebPushRequest(new Request(SERVER_FUNCTION, { method: 'POST', headers: webViewHeaders(ORIGIN) }), subscription),
    ).rejects.toThrow(SIGN_IN_REQUIRED)
  })

  it.each([null, 'null', 'https://example.com'])('refuses an invalid Origin %s', async (origin) => {
    await expect(
      registerPushDeviceRequest(new Request(SERVER_FUNCTION, { method: 'POST', headers: webViewHeaders(origin) }), DEVICE),
    ).rejects.toThrow('cross-origin mutation rejected')
    expect(await targets()).toEqual([])
  })

  it('accepts a request supplied by another server runtime', async () => {
    const foreign = { url: SERVER_FUNCTION, method: 'POST', headers: webViewHeaders(ORIGIN) } as Request
    await registerPushDeviceRequest(foreign, DEVICE)
    expect(await targets()).toEqual([DEVICE.token])
  })

  it('refuses to register an administrator’s device while impersonating a player', async () => {
    const player = await auth.api.signUpEmail({
      body: { email: `player-${randomUUID()}@example.com`, password: 'password1234', name: 'Player' },
    })
    const impersonating = await auth.api.impersonateUser({
      body: { userId: player.user.id },
      headers: new Headers({ cookie: cookieOf(administrator) }),
      returnHeaders: true,
    })
    await expect(
      registerPushDeviceRequest(
        new Request(SERVER_FUNCTION, { method: 'POST', headers: webViewHeaders(ORIGIN, cookieOf(administrator, impersonating.headers)) }),
        DEVICE,
      ),
    ).rejects.toThrow('stop impersonating')
    expect(await targets(player.user.id)).toEqual([])
  })

  it('forgets the device on sign-out from the same WebView', async () => {
    await register()
    await unregisterPushDeviceRequest(new Request(SERVER_FUNCTION, { method: 'POST', headers: webViewHeaders(ORIGIN) }), DEVICE.token)
    expect(await targets()).toEqual([])
  })

  it('stops pushing once the session signs out, though the app never said goodbye, and moves to the next account', async () => {
    await register()
    await auth.api.signOut({ headers: new Headers({ cookie }) })
    expect(await targets()).toEqual([])
    expect(await local.database.select().from(pushTokens).where(eq(pushTokens.token, DEVICE.token))).toEqual([])
    const next = await signUp('Next')
    await register(next.cookie)
    expect(await targets(next.id)).toEqual([DEVICE.token])
    expect(await targets()).toEqual([])
  })

  it('stops pushing once the session that registered the device expires', async () => {
    await register()
    await local.database
      .update(session)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(session.userId, playerId))
    expect(await targets()).toEqual([])
  })

  it('ends standing access to the calendar link, browsers, and a device whose session expired, which push targets skip', async () => {
    await register()
    const subscription = { endpoint: `https://fcm.googleapis.com/fcm/send/${playerId}`, p256dh: `B${'a'.repeat(86)}`, auth: 'b'.repeat(22) }
    await operator.registerWebPushSubscription({ userId: playerId, subscription, now: Date.now() })
    await operator.replaceCalendarFeed(playerId, randomUUID(), Date.now())
    await local.database
      .update(session)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(session.userId, playerId))
    const before = await rechecks(playerId)
    await deviceAccess(operator).endStandingAccess(playerId)
    expect(await local.database.select().from(pushTokens).where(eq(pushTokens.userId, playerId))).toEqual([])
    expect(await rechecks(playerId)).toBeGreaterThan(before)
    expect(await operator.webPushTargets([playerId])).toEqual([])
    expect(await operator.calendarFeedByUser(playerId)).toBeNull()
  })

  it('keeps pushing to a device that registers again with the session a password change replaced its own with', async () => {
    await register()
    const changed = await auth.api.changePassword({
      body: { currentPassword: 'password1234', newPassword: 'password5678', revokeOtherSessions: true },
      headers: new Headers({ cookie }),
      returnHeaders: true,
    })
    expect(await targets()).toEqual([])
    await register(cookieOf(changed.headers))
    expect(await targets()).toEqual([DEVICE.token])
  })

  it('keeps pushing to the account’s other devices when one of its sessions signs out', async () => {
    const other = { token: 'ExponentPushToken[other-device]', platform: 'android' as const }
    const signedIn = await auth.api.signInEmail({ body: { email, password: 'password1234' }, returnHeaders: true })
    await register()
    await register(cookieOf(signedIn.headers), other)
    await auth.api.signOut({ headers: new Headers({ cookie }) })
    expect(await targets()).toEqual([other.token])
  })

  it('forgets the device its session registered once notifications are turned off and the shell gives no token', async () => {
    await register()
    const before = await rechecks(playerId)
    await unregisterPushDeviceRequest(new Request(SERVER_FUNCTION, { method: 'POST', headers: webViewHeaders(ORIGIN) }))
    expect(await targets()).toEqual([])
    expect(await rechecks(playerId)).toBeGreaterThan(before)
  })

  it('revokes the sessions and disconnects the player’s live updates even when forgetting a session’s device fails', async () => {
    const disconnectUser = vi.fn()
    const failing = authWith({
      disconnectUser,
      forgetSession: async () => {
        throw new Error('the product database is down')
      },
    })
    expect(await failing.api.revokeSessions({ headers: new Headers({ cookie }) })).toEqual({ status: true })
    expect(disconnectUser).toHaveBeenCalledWith(playerId)
  })

  it('refuses to record a device against a session id that is not an id', async () => {
    await expect(
      operator.registerPushToken({ userId: playerId, token: DEVICE.token, platform: 'ios', sessionId: '', now: Date.now() }),
    ).rejects.toThrow()
  })
})
