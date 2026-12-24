import crypto from 'node:crypto'
import { z } from 'zod'
import type { LivePositions } from '../contracts/realtime'
import { isSameOriginRequest } from './origins'
import type { Signals } from './product/runtime'
import { CentrifugoPublisher, type PublishOptions } from './realtimePublisher'
import { reportServerFailure } from './serverTelemetry'

/** Who a token is for: a signed-in player, or null for a guest, who follows only the public channels. */
export type RealtimeViewer = { id: string; admin: boolean } | null

export type RealtimeTicketOptions = {
  viewer: (request: Request) => Promise<RealtimeViewer>
  /** The battle a link opens, once the viewer is seated in it; throws a `Response` otherwise. */
  battleId: (token: string, userId: string) => Promise<string>
}

type Publication = { channel: string; data: unknown; options?: PublishOptions }

/** Every connection follows these, guests included. */
export const PUBLIC_CHANNELS = ['public:signals', 'public:discover']
const tokenLifetimeSeconds = 5 * 60
// centrifuge-js reconnects after this code with a fresh token, so the token route rechecks the session and admin role.
const STATE_INVALIDATED = { code: 3014, reason: 'state invalidated' }
const requestTimeoutMs = 5_000
/** How long a page's render waits for its positions; without them its first connection refetches everything. */
const POSITIONS_TIMEOUT_MS = 500

/** The server-side channels a viewer's connection follows. */
const channelsOf = (viewer: RealtimeViewer) =>
  viewer ? [`user:${viewer.id}`, ...(viewer.admin ? ['admin:users'] : []), ...PUBLIC_CHANNELS] : PUBLIC_CHANNELS

/** Centrifugo's server API and the secret it shares with this server; without both, live updates are off and clients poll. */
export function realtimeConfig(environment: NodeJS.ProcessEnv) {
  const apiUrl = environment.REALTIME_API_URL?.trim().replace(/\/$/, '')
  const secret = environment.REALTIME_SECRET?.trim()
  return apiUrl && secret ? { apiUrl, secret } : undefined
}

/**
 * What one committed call publishes: which scopes to refetch, never product state. Payloads that differ between
 * publications must not coalesce, since the newer would replace scopes the older still had to deliver.
 */
export function signalPublications(signals: Signals): Publication[] {
  const separate = { coalesce: false }
  return [
    ...Array.from(signals.users, ([userId, scopes]) => ({ channel: `user:${userId}`, data: { scopes: [...scopes] }, options: separate })),
    ...(signals.admin ? [{ channel: 'admin:users', data: { scope: 'admin-users' } }] : []),
    ...Array.from(signals.public, (scope) =>
      scope === 'discover-activity'
        ? { channel: 'public:discover', data: {} }
        : { channel: 'public:signals', data: { scope }, options: separate },
    ),
    ...Array.from(signals.battles, ([battleId, changes]) => ({
      channel: `battle:${battleId}`,
      data: { changes: [...changes], ...(typeof signals.seqs.get(battleId) === 'number' && { seq: signals.seqs.get(battleId) }) },
      options: separate,
    })),
  ]
}

/** Publishes what each committed product call changed, in the background; a no-op without Centrifugo. */
export function realtimePublisher(environment: NodeJS.ProcessEnv): (signals: Signals) => void {
  const config = realtimeConfig(environment)
  if (!config) return () => {}
  const publisher = new CentrifugoPublisher({
    apiUrl: config.apiUrl,
    apiKey: config.secret,
    onError: (error, channel) => reportServerFailure({ event: 'realtime_publish_failed', channel, error }, 'warn'),
  })
  return (signals) => {
    for (const { channel, data, options } of signalPublications(signals)) publisher.publish(channel, data, options)
  }
}

/** Ends a player's live connections so each reconnects through the token route, which refuses an ended session. */
export function realtimeDisconnect(environment: NodeJS.ProcessEnv): (userId: string) => void {
  const config = realtimeConfig(environment)
  if (!config) return () => {}
  return (userId) =>
    void fetch(`${config.apiUrl}/disconnect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': config.secret },
      body: JSON.stringify({ user: userId, disconnect: STATE_INVALIDATED }),
      signal: AbortSignal.timeout(requestTimeoutMs),
    })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as { error?: unknown }
        if (!response.ok || body.error) throw new Error(`Realtime disconnect failed with status ${response.status}`)
      })
      // The token expires within minutes anyway, so a failed disconnect only delays the end of access.
      .catch((error: unknown) => reportServerFailure({ event: 'realtime_disconnect_failed', error }, 'warn'))
}

/**
 * Where each of the viewer's channels stands now, or null when live updates are off or do not answer in time. Taken before
 * a page reads its data, so any change that data lacks is published after it.
 */
export async function livePositions(environment: NodeJS.ProcessEnv, viewer: RealtimeViewer): Promise<LivePositions | null> {
  const config = realtimeConfig(environment)
  if (!config) return null
  const channels = channelsOf(viewer)
  try {
    const response = await fetch(`${config.apiUrl}/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': config.secret },
      body: JSON.stringify({ commands: channels.map((channel) => ({ history: { channel, limit: 0 } })), parallel: true }),
      signal: AbortSignal.timeout(POSITIONS_TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`Realtime positions failed with status ${response.status}`)
    const { replies } = positionsSchema.parse(await response.json())
    return Object.fromEntries(channels.map((channel, index) => [channel, replies[index]!.history]))
  } catch (error) {
    // The page still opens, and its first connection refetches everything, as it does without positions.
    reportServerFailure({ event: 'realtime_positions_failed', error }, 'warn')
    return null
  }
}

/** Centrifugo leaves out an offset of zero. */
const positionsSchema = z.object({
  replies: z.array(z.object({ history: z.object({ offset: z.number().default(0), epoch: z.string().min(1) }) })),
})

/**
 * Answers `POST /api/realtime/token`: a connection token with the viewer's server-side channels, or, for `{ battle }`, a
 * subscription token for that battle's channel once the viewer is seated in it. A 401 or 403 is final for the client, and
 * a 404 says live updates are off, so it polls instead.
 */
export async function realtimeTicket(
  request: Request,
  environment: NodeJS.ProcessEnv,
  { viewer, battleId }: RealtimeTicketOptions,
  now = Date.now(),
) {
  if (!isSameOriginRequest(request)) return new Response('cross-origin mutation rejected', { status: 403 })
  const config = realtimeConfig(environment)
  if (!config) return Response.json({ error: 'live updates are off' }, { status: 404 })
  const body: unknown = await request.json().catch(() => ({}))
  const battle = body && typeof body === 'object' && 'battle' in body ? body.battle : undefined
  if (battle !== undefined && typeof battle !== 'string') return Response.json({ error: 'invalid battle' }, { status: 400 })
  const current = await viewer(request)
  const headers = { 'cache-control': 'no-store' }
  if (battle === undefined) {
    return Response.json(
      { token: signRealtimeToken(current?.id ?? '', { channels: channelsOf(current) }, config.secret, now) },
      { headers },
    )
  }
  if (!current) return Response.json({ error: 'unauthenticated' }, { status: 401 })
  let id: string
  try {
    id = await battleId(battle, current.id)
  } catch (error) {
    // Spectators and referees are refused alike, since signals follow seats; they poll.
    if (error instanceof Response) return Response.json({ error: 'battle not available' }, { status: 403 })
    throw error
  }
  const channel = `battle:${id}`
  return Response.json({ token: signRealtimeToken(current.id, { channel }, config.secret, now), channel }, { headers })
}

/** An HS256 JWT Centrifugo verifies with the shared secret; the subject and expiry always override `claims`. */
export function signRealtimeToken(subject: string, claims: Record<string, unknown>, secret: string, now = Date.now()) {
  const payload = { ...claims, sub: subject, exp: Math.floor(now / 1000) + tokenLifetimeSeconds }
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}`
  return `${unsigned}.${crypto.createHmac('sha256', secret).update(unsigned).digest('base64url')}`
}
