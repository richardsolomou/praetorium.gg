import { Centrifuge, State, UnauthorizedError } from 'centrifuge'
import { posthog } from 'posthog-js'
import { NATIVE_EVENTS } from '../contracts/nativeBridge'
import { REALTIME_TOKEN_SECONDS } from '../contracts/realtime'

/**
 * Fetches a connection token, or with `battle` a subscription token and the channel it opens. A 401 or 403 refuses this
 * viewer and a 404 means live updates are off; each becomes Centrifuge's `UnauthorizedError`, which stops it asking again,
 * so the page polls. Any other failure is retried with backoff.
 */
export async function realtimeToken(body: { battle?: string } = {}) {
  const response = await fetch('/api/realtime/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  })
  if ([401, 403, 404].includes(response.status)) throw new UnauthorizedError(`realtime access refused (${response.status})`)
  if (!response.ok) throw new Error(`Realtime authentication failed with status ${response.status}`)
  return (await response.json()) as { token: string; channel?: string }
}

/** A client for this page's own origin; it fetches and refreshes its connection token itself. */
export function createRealtimeClient(location: Pick<Location, 'host' | 'protocol'> = window.location) {
  const url = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/connection/websocket`
  const client = new Centrifuge(url, {
    getToken: async () => {
      const askedAt = Date.now()
      const { token } = await realtimeToken()
      tokenAskedAt = askedAt
      return token
    },
  })
  reportOutages(client)
  return client
}

/** Sent by the server when a player's session or role changes; the client reconnects with a fresh token. */
export const STATE_INVALIDATED = 3014

let shared: { client: Centrifuge; holders: number; signedIn?: boolean } | undefined
let listening = false
let tokenAskedAt = 0

/**
 * The app shell's foreground signal. The system may have dropped the socket while the app was away without closing it,
 * so a held connection starts afresh rather than wait for a missed ping; a reconnect this page asks for is no outage.
 */
function resume() {
  if (!shared || shared.client.state === State.Disconnected) return
  shared.client.disconnect()
  // A token that ran out meanwhile would be refused, and the client then waits before it asks for another.
  if (Date.now() - tokenAskedAt >= REALTIME_TOKEN_SECONDS * 1000) shared.client.setToken('')
  shared.client.connect()
}

/**
 * The page's one connection, shared by the product signals and an open battle, connected while anyone holds it. Holding it
 * with a different `signedIn` reconnects with a new token, since the server-side channels belong to whoever was signed in.
 */
export function holdRealtimeClient({ signedIn }: { signedIn?: boolean } = {}) {
  if (!shared) shared = { client: createRealtimeClient(), holders: 0 }
  if (!listening) {
    listening = true
    window.addEventListener(NATIVE_EVENTS.appResume, resume)
  }
  const held = shared
  held.holders++
  if (signedIn !== undefined && held.signedIn !== undefined && signedIn !== held.signedIn) {
    held.client.disconnect()
    held.client.setToken('')
  }
  if (signedIn !== undefined) held.signedIn = signedIn
  if (held.client.state === State.Disconnected) held.client.connect()
  let released = false
  return {
    client: held.client,
    release: () => {
      if (released) return
      released = true
      held.holders--
      if (held.holders > 0 || shared !== held) return
      shared = undefined
      held.client.disconnect()
    },
  }
}

// A hidden tab's socket is often closed by the browser to save power, which is not an outage the player sees.
const hidden = () => globalThis.document?.visibilityState === 'hidden'

function reportOutages(client: Centrifuge) {
  let wasUp = false
  let lostAt: number | undefined
  const lose = (how: 'interrupted' | 'failed') => {
    if (lostAt !== undefined) return
    lostAt = Date.now()
    posthog.capture('realtime_connection_lost', { how, hidden: hidden(), was_up: wasUp })
  }
  client.on('connected', () => {
    if (lostAt !== undefined) posthog.capture('realtime_connection_restored', { down_ms: Date.now() - lostAt, hidden: hidden() })
    lostAt = undefined
    wasUp = true
  })
  // Code 0 is a connect or disconnect this page asked for, 3014 the server asking it to fetch a new token after a session
  // ended, and a disconnect with code 1 a refused token: none of them is an outage.
  client.on('connecting', ({ code }) => {
    if (code !== 0 && code !== STATE_INVALIDATED) lose('interrupted')
  })
  client.on('disconnected', ({ code }) => {
    if (code > 1) lose('failed')
  })
}
