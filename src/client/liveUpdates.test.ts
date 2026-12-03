import { QueryClient, type QueryKey } from '@tanstack/react-query'
import { State } from 'centrifuge'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

type Handler = (event: never) => void
class Emitter {
  private readonly handlers = new Map<string, Set<Handler>>()
  on(event: string, handler: Handler) {
    this.handlers.set(event, (this.handlers.get(event) ?? new Set()).add(handler))
    return this
  }
  off(event: string, handler: Handler) {
    this.handlers.get(event)?.delete(handler)
    return this
  }
  emit(event: string, payload: unknown) {
    for (const handler of this.handlers.get(event) ?? []) handler(payload as never)
  }
}

const mocks = vi.hoisted(() => ({
  effects: [] as (() => void | (() => void))[],
  queries: undefined as unknown as QueryClient,
  client: undefined as unknown as Emitter & { state: string; newSubscription: ReturnType<typeof vi.fn> },
  subscriptions: [] as (Emitter & { subscribe: ReturnType<typeof vi.fn> })[],
}))

vi.mock('react', () => ({
  useEffect: (effect: () => void | (() => void)) => mocks.effects.push(effect),
  useCallback: (callback: unknown) => callback,
  useMemo: (factory: () => unknown) => factory(),
  useState: () => [false, vi.fn()],
}))
vi.mock('@tanstack/react-query', async (actual) => ({
  ...(await actual<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => mocks.queries,
}))
vi.mock('./queries', () => ({
  battleQuery: (token: string) => ({ queryKey: ['battle', token] }),
  battlesQuery: () => ({ queryKey: ['battles'] }),
}))
vi.mock('./realtime', () => ({
  STATE_INVALIDATED: 3014,
  holdRealtimeClient: () => ({ client: mocks.client, release: vi.fn() }),
  realtimeToken: async () => ({ token: 'token', channel: 'battle:battle-id' }),
}))

import { useLiveBattle, useLiveProduct } from './liveUpdates'
import { sendingBattleCommands } from './pendingWrites'
import { battleReplayKey, meKey } from './queries/queryKeys'

const TOKEN = 'battle-token'
const BATTLE: QueryKey = ['battle', TOKEN]

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  mocks.effects = []
  mocks.subscriptions = []
  mocks.queries = new QueryClient()
  mocks.client = Object.assign(new Emitter(), {
    state: State.Connected,
    newSubscription: vi.fn(() => {
      const subscription = Object.assign(new Emitter(), { subscribe: vi.fn() })
      mocks.subscriptions.push(subscription)
      return subscription
    }),
    removeSubscription: vi.fn(),
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** Holds data under each key, as an open screen would, so a refetch shows as an invalidated query. */
function holding(...keys: QueryKey[]) {
  for (const key of keys) mocks.queries.setQueryData(key, key === BATTLE ? { kind: 'battle', view: { seq: 8 } } : {})
}
const refetched = (key: QueryKey) => mocks.queries.getQueryState(key)?.isInvalidated === true

async function openBattle() {
  useLiveBattle(TOKEN)
  for (const effect of mocks.effects) effect()
  await vi.advanceTimersByTimeAsync(0)
  return mocks.subscriptions[0]!
}

it('leaves a battle alone when its screen already holds the command a publication names', async () => {
  const battle = await openBattle()
  holding(BATTLE, ['battles'])
  battle.emit('publication', { data: { changes: ['log'], seq: 8 } })
  await vi.advanceTimersByTimeAsync(0)
  expect([refetched(BATTLE), refetched(['battles'])]).toEqual([false, true])
})

it('refetches a battle when a publication names a later command', async () => {
  const battle = await openBattle()
  holding(BATTLE)
  battle.emit('publication', { data: { changes: ['log'], seq: 9 } })
  await vi.advanceTimersByTimeAsync(0)
  expect(refetched(BATTLE)).toBe(true)
})

it('waits for this device’s own command to answer rather than refetching the battle it already gets back', async () => {
  const battle = await openBattle()
  mocks.queries.setQueryData(BATTLE, { kind: 'battle', view: { seq: 8 } })
  let answer!: () => void
  const sending = sendingBattleCommands(TOKEN, new Promise<void>((resolve) => (answer = resolve)))
  battle.emit('publication', { data: { changes: ['log'], seq: 9 } })
  mocks.queries.setQueryData(BATTLE, { kind: 'battle', view: { seq: 9 } })
  answer()
  await sending
  await vi.advanceTimersByTimeAsync(0)
  expect(refetched(BATTLE)).toBe(false)
})

it('refetches the battle once this device’s command has gone unanswered for three seconds', async () => {
  const battle = await openBattle()
  holding(BATTLE)
  let answer!: () => void
  const sending = sendingBattleCommands(TOKEN, new Promise<void>((resolve) => (answer = resolve)))
  battle.emit('publication', { data: { changes: ['log'], seq: 9 } })
  await vi.advanceTimersByTimeAsync(3_000)
  const waited = refetched(BATTLE)
  answer()
  await sending
  expect(waited).toBe(true)
})

it('refetches the replay of a battle whose army froze, which moves no command', async () => {
  const battle = await openBattle()
  holding(BATTLE, battleReplayKey(TOKEN))
  battle.emit('publication', { data: { changes: ['rules'] } })
  await vi.advanceTimersByTimeAsync(0)
  expect(refetched(battleReplayKey(TOKEN))).toBe(true)
})

it('refetches nothing when a battle subscription recovers every publication it missed', async () => {
  const battle = await openBattle()
  holding(BATTLE)
  battle.emit('subscribed', { wasRecovering: true, recovered: true })
  expect(refetched(BATTLE)).toBe(false)
})

it('refetches a battle whose subscription could not recover what it missed', async () => {
  const battle = await openBattle()
  holding(BATTLE)
  battle.emit('subscribed', { wasRecovering: true, recovered: false })
  await vi.advanceTimersByTimeAsync(0)
  expect(refetched(BATTLE)).toBe(true)
})

/** A page whose connection is up, past the refetch its first connection makes. */
async function openProduct() {
  useLiveProduct(true)
  for (const effect of mocks.effects) effect()
  await vi.advanceTimersByTimeAsync(0)
}

it('refetches what a player’s publication names and nothing else', async () => {
  await openProduct()
  holding(['friendships'], ['collection'])
  mocks.client.emit('publication', { channel: 'user:player-1', data: { scopes: ['friends'] } })
  await vi.advanceTimersByTimeAsync(0)
  expect([refetched(['friendships']), refetched(['collection'])]).toEqual([true, false])
})

it('refetches every product query once when several channels fail to recover together', async () => {
  await openProduct()
  const invalidate = vi.spyOn(mocks.queries, 'invalidateQueries')
  for (const channel of ['user:player-1', 'public:signals'])
    mocks.client.emit('subscribed', { channel, wasRecovering: true, recovered: false })
  await vi.advanceTimersByTimeAsync(0)
  expect(invalidate.mock.calls.filter(([filters]) => filters?.predicate)).toHaveLength(1)
})

it('rereads who is signed in once a session the server ended has had time to be replaced', async () => {
  await openProduct()
  holding(meKey())
  mocks.client.emit('disconnected', { code: 3014 })
  await vi.advanceTimersByTimeAsync(4_999)
  const early = refetched(meKey())
  await vi.advanceTimersByTimeAsync(1)
  expect([early, refetched(meKey())]).toEqual([false, true])
})
