import { QueryClient, QueryObserver, type QueryKey } from '@tanstack/react-query'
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
  client: undefined as unknown as Emitter & {
    state: string
    newSubscription: ReturnType<typeof vi.fn>
    history: ReturnType<typeof vi.fn>
  },
  subscriptions: [] as (Emitter & { subscribe: ReturnType<typeof vi.fn> })[],
  dropClosedGroups: vi.fn(async () => {}),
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
vi.mock('./offline/groupCopies', () => ({ dropClosedGroups: mocks.dropClosedGroups }))
vi.mock('./realtime', () => ({
  STATE_INVALIDATED: 3014,
  holdRealtimeClient: () => ({ client: mocks.client, release: vi.fn() }),
  realtimeToken: async () => ({ token: 'token', channel: 'battle:battle-id' }),
}))

import { useLiveBattle, useLiveProduct } from './liveUpdates'
import { sendingBattleCommands } from './pendingWrites'
import { battleReplayKey, livePositionsKey, meKey } from './queries/queryKeys'

const TOKEN = 'battle-token'
const BATTLE: QueryKey = ['battle', TOKEN]

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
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
    history: vi.fn(),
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

it('refetches a battle whose missed command was followed by another change', async () => {
  const battle = await openBattle()
  holding(BATTLE)
  battle.emit('subscribed', { wasRecovering: true, recovered: true })
  battle.emit('publication', { data: { changes: ['log'], seq: 9 } })
  battle.emit('publication', { data: { changes: ['drafts'] } })
  await vi.advanceTimersByTimeAsync(0)
  expect(refetched(BATTLE)).toBe(true)
})

/** A page the server rendered for `player-1` with its channels at these offsets, whose connection has just come up. */
type Since = { since: { offset: number } }
async function joinWith(history: (channel: string, options: Since) => unknown, me = 'player-1') {
  mocks.queries.setQueryData(meKey(), { id: me, role: 'user' })
  mocks.queries.setQueryData(livePositionsKey(), {
    'user:player-1': { offset: 3, epoch: 'a' },
    'public:signals': { offset: 7, epoch: 'b' },
  })
  holding(['friendships'], ['public-battles'], ['collection'])
  mocks.client.history.mockImplementation(async (channel: string, options: never) => history(channel, options))
  await openProduct()
  return [['friendships'], ['public-battles'], ['collection']].map(refetched)
}

it('checks the saved groups when a connection can’t say what it missed', async () => {
  mocks.dropClosedGroups.mockClear()
  await openProduct()
  expect(mocks.dropClosedGroups).toHaveBeenCalledOnce()
})

it.each([
  ['a change to the player’s groups that moves their events', { scopes: ['groups', 'sealed-events'] }, 1],
  ['a change to their hidden-list games', { scopes: ['sealed-events', 'onboarding'] }, 0],
  ['a change to a group alone', { scopes: ['groups'] }, 0],
])('checks the saved groups after %s', async (_change, data, checks) => {
  await openProduct()
  // Joining checks them once itself, and the next check waits for that one's window to end.
  await vi.advanceTimersByTimeAsync(10_000)
  mocks.dropClosedGroups.mockClear()
  mocks.client.emit('publication', { channel: 'user:player-1', data })
  expect(mocks.dropClosedGroups).toHaveBeenCalledTimes(checks)
})

it('refetches nothing on joining when nothing was published since the page was rendered', async () => {
  expect(await joinWith((_channel, { since }) => ({ publications: [], offset: since.offset }))).toEqual([false, false, false])
})

it('refetches only what changed between the page’s render and its first connection', async () => {
  const published: Record<string, unknown[]> = {
    'user:player-1': [{ data: { scopes: ['friends'] } }],
    'public:signals': [{ data: { scope: 'battles' } }],
  }
  expect(
    await joinWith((channel, { since }) => ({ publications: published[channel], offset: since.offset + published[channel]!.length })),
  ).toEqual([true, true, false])
})

it('keeps the player’s own data when only a public channel’s history is too short', async () => {
  const history = (channel: string, { since }: Since) => ({
    publications: [],
    offset: since.offset + (channel === 'public:signals' ? 200 : 0),
  })
  expect(await joinWith(history)).toEqual([false, true, false])
})

it.each([
  ['its history no longer reaches back to the page', () => ({ publications: [], offset: 200 }), 'player-1'],
  ['the server refuses its position', () => Promise.reject(new Error('unrecoverable position')), 'player-1'],
  // Every history is complete, so only the account differs.
  [
    'the page was rendered for another player',
    (_channel: string, { since }: Since) => ({ publications: [], offset: since.offset }),
    'player-2',
  ],
])('refetches everything on joining when %s', async (_reason, history, me) => {
  expect(await joinWith(history, me)).toEqual([true, true, true])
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

/** An open page whose friends are on screen, with how often they were read since, and the player's return to it. */
async function awayFromFriends() {
  await openProduct()
  const read = vi.fn(async () => ({}))
  mocks.queries.setQueryData(['friendships'], {})
  const close = new QueryObserver(mocks.queries, { queryKey: ['friendships'], queryFn: read, staleTime: 1_000 }).subscribe(() => {})
  // Old by now, and still short of the poll that this file's `useState`, never connected, leaves running.
  await vi.advanceTimersByTimeAsync(5_000)
  const comeBack = async (forMs: number) => {
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(forMs)
    return read.mock.calls.length
  }
  return { read, comeBack, close }
}
const joins = (recovered: boolean) => {
  mocks.client.state = State.Connected
  mocks.client.emit('connected', {})
  mocks.client.emit('subscribed', { channel: 'user:player-1', wasRecovering: true, recovered })
}

it.each([
  ['the connection stayed up', State.Connected, async () => ({}), () => {}, 0],
  ['the connection comes back and replays what was missed', State.Connecting, undefined, () => joins(true), 0],
  ['the connection comes back and can’t say what was missed', State.Connecting, undefined, () => joins(false), 1],
  ['the connection stays away', State.Connecting, undefined, () => {}, 1],
  ['the system dropped the connection unseen', State.Connected, () => new Promise(() => {}), () => {}, 1],
])('on the player’s return, when %s, rereads what is on screen only if it may have changed', async (_case, state, answer, then, reads) => {
  const { read, comeBack, close } = await awayFromFriends()
  mocks.client.state = state
  if (answer) mocks.client.history.mockImplementation(answer)
  const atOnce = await comeBack(500)
  then()
  await vi.advanceTimersByTimeAsync(5_000)
  expect([atOnce, read.mock.calls.length]).toEqual([0, reads])
  close()
})

it('does not take an answer from before the player left again for one about what changed since', async () => {
  const { read, comeBack, close } = await awayFromFriends()
  let answer!: (history: object) => void
  mocks.client.history.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
  mocks.client.history.mockImplementation(() => new Promise(() => {}))
  await comeBack(500)
  await comeBack(500)
  answer({})
  await vi.advanceTimersByTimeAsync(5_000)
  expect(read).toHaveBeenCalledTimes(1)
  close()
})

it('rereads what is on screen at once on the player’s return while live updates are off', async () => {
  const { comeBack, close } = await awayFromFriends()
  mocks.client.state = State.Disconnected
  expect(await comeBack(0)).toBe(1)
  close()
})

it('reads a change that was waiting for its window as soon as the player returns', async () => {
  const { read, comeBack, close } = await awayFromFriends()
  const signal = () => mocks.client.emit('publication', { channel: 'user:player-1', data: { scopes: ['friends'] } })
  signal()
  await vi.advanceTimersByTimeAsync(1)
  signal()
  await vi.advanceTimersByTimeAsync(1)
  mocks.client.history.mockImplementation(async () => ({}))
  const before = read.mock.calls.length
  expect([before, await comeBack(0)]).toEqual([1, 2])
  close()
})
