import crypto from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { livePositions, realtimeTicket, signalPublications, type RealtimeTicketOptions, type RealtimeViewer } from './realtime'

beforeEach(() => {
  vi.stubEnv('APP_URL', undefined)
  vi.stubEnv('TRUST_PROXY', undefined)
})
afterEach(() => vi.unstubAllEnvs())

const secret = 'secret'
const environment = { REALTIME_API_URL: 'http://centrifugo:8000/api', REALTIME_SECRET: secret }
const now = 100_000

function payloadOf(token: string) {
  const [header, payload, signature] = token.split('.')
  expect(signature).toBe(crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url'))
  return JSON.parse(Buffer.from(payload!, 'base64url').toString()) as unknown
}

function ticket(viewer: RealtimeViewer, body: unknown = {}, options: Partial<RealtimeTicketOptions> = {}) {
  const request = new Request('https://app.example/api/realtime/token', {
    method: 'POST',
    headers: { origin: 'https://app.example', 'sec-fetch-site': 'same-origin' },
    body: JSON.stringify(body),
  })
  return realtimeTicket(request, environment, { viewer: async () => viewer, battleId: async () => 'battle-1', ...options }, now)
}

describe('realtime connection token', () => {
  it('gives a guest only the public channels', async () => {
    const { token } = (await (await ticket(null)).json()) as { token: string }
    expect(payloadOf(token)).toEqual({ channels: ['public:signals', 'public:discover'], sub: '', exp: 400 })
  })

  it('adds a player’s own channel', async () => {
    const { token } = (await (await ticket({ id: 'player-1', admin: false })).json()) as { token: string }
    expect(payloadOf(token)).toMatchObject({ channels: ['user:player-1', 'public:signals', 'public:discover'], sub: 'player-1' })
  })

  it('adds the admin channel only for an administrator', async () => {
    const { token } = (await (await ticket({ id: 'admin-1', admin: true })).json()) as { token: string }
    expect(payloadOf(token)).toMatchObject({ channels: ['user:admin-1', 'admin:users', 'public:signals', 'public:discover'] })
  })

  it('refuses a cross-origin request', async () => {
    const request = new Request('https://app.example/api/realtime/token', {
      method: 'POST',
      headers: { origin: 'https://attacker.example' },
    })
    const options = { viewer: async () => null, battleId: async () => 'battle-1' }
    expect((await realtimeTicket(request, environment, options, now)).status).toBe(403)
  })

  it('answers 404 when live updates are off, so the page polls', async () => {
    const request = new Request('https://app.example/api/realtime/token', {
      method: 'POST',
      headers: { origin: 'https://app.example', 'sec-fetch-site': 'same-origin' },
    })
    expect((await realtimeTicket(request, {}, { viewer: async () => null, battleId: async () => 'battle-1' }, now)).status).toBe(404)
  })
})

describe('realtime battle token', () => {
  it('opens the battle’s channel for a seated player', async () => {
    const battleId = vi.fn(async () => 'battle-1')
    const response = await ticket({ id: 'player-1', admin: false }, { battle: 'link-token' }, { battleId })
    const { token, channel } = (await response.json()) as { token: string; channel: string }
    expect(battleId).toHaveBeenCalledWith('link-token', 'player-1')
    expect([channel, payloadOf(token)]).toEqual(['battle:battle-1', { channel: 'battle:battle-1', sub: 'player-1', exp: 400 }])
  })

  it('refuses a player the seat check refuses', async () => {
    const battleId = async () => {
      throw new Response('you are not in this battle', { status: 403 })
    }
    expect((await ticket({ id: 'player-1', admin: false }, { battle: 'link-token' }, { battleId })).status).toBe(403)
  })

  it('refuses a guest', async () => {
    expect((await ticket(null, { battle: 'link-token' })).status).toBe(401)
  })
})

describe('live positions', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('names where each of the viewer’s channels stands, a channel nothing was published to included', async () => {
    const answers = [{ offset: 4, epoch: 'a' }, { offset: 9, epoch: 'b' }, { epoch: 'c' }]
    const request = vi.fn(async () => Response.json({ replies: answers.map((history) => ({ history })) }))
    vi.stubGlobal('fetch', request)
    expect(await livePositions(environment, { id: 'player-1', admin: false })).toEqual({
      'user:player-1': { offset: 4, epoch: 'a' },
      'public:signals': { offset: 9, epoch: 'b' },
      'public:discover': { offset: 0, epoch: 'c' },
    })
  })

  it.each([
    ['a channel is refused', async () => Response.json({ replies: [{ error: { code: 102 } }, { history: { epoch: 'b' } }] })],
    ['Centrifugo is down', async () => Promise.reject(new TypeError('fetch failed'))],
  ])('answers none when %s, so the page still opens', async (_reason, answer) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(answer))
    expect(await livePositions(environment, null)).toBeNull()
  })
})

describe('signal publications', () => {
  it('maps each signal to its channel', () => {
    const publications = signalPublications({
      users: new Map([['player-1', new Set(['rosters', 'friends'] as const)]]),
      public: new Set(['battles', 'discover-activity'] as const),
      admin: true,
      battles: new Map([
        ['battle-1', new Set(['log', 'drafts'] as const)],
        ['battle-2', new Set(['log'] as const)],
      ]),
      seqs: new Map([
        ['battle-1', 8],
        ['battle-2', null],
      ]),
    })
    expect(publications.map(({ channel, data }) => [channel, data])).toEqual([
      ['user:player-1', { scopes: ['rosters', 'friends'] }],
      ['admin:users', { scope: 'admin-users' }],
      ['public:signals', { scope: 'battles' }],
      ['public:discover', {}],
      ['battle:battle-1', { changes: ['log', 'drafts'], seq: 8 }],
      ['battle:battle-2', { changes: ['log'] }],
    ])
  })
})
