import { afterEach, describe, expect, it, vi } from 'vitest'
import { BCP_40K } from '../core/bcpBattle'
import {
  bcpAccountLabel,
  bcpBattles,
  bcpBudget,
  bcpUser,
  clearBcpChallenges,
  invalidateBcpChallenges,
  issueBcpChallenge,
  matchesBcpChallenge,
} from './bcp'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  clearBcpChallenges()
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

type Answer = Response | Promise<Response> | null | undefined
type Bcp = {
  users?: Record<string, object>
  /** The user's events as BCP pages them, oldest first; every page past the first is asked for by the last one's cursor. */
  pages?: unknown[][]
  /** A cursor for the last page too, as BCP handing one back twice. */
  repeatLastCursor?: boolean
  events?: Record<string, object>
  /** The tables of one round of an event. */
  rounds?: (eventId: string, round: number) => unknown[]
  /** Answers a request before the rest, as BCP failing or stalling there. */
  answer?: (url: URL, signal: AbortSignal | null | undefined) => Answer
}

/**
 * BCP's web-app API as an import reads it. A request off its contract, such as one without the
 * web app's client headers or with a cursor BCP never gave, is refused, which fails the import.
 */
function serveBcp({ users = {}, pages = [[]], repeatLastCursor = false, events = {}, rounds = () => [], answer }: Bcp) {
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const headers = new Headers(init?.headers)
    if (
      url.origin !== 'https://newprod-api.bestcoastpairings.com' ||
      headers.get('client-id') !== 'web-app' ||
      headers.get('env') !== 'bcp'
    )
      return new Response(null, { status: 403 })
    const answered = await answer?.(url, init?.signal)
    if (answered) return answered
    const params = Object.fromEntries(url.searchParams)
    const [, version, kind, id, sub, ...rest] = url.pathname.split('/')
    if (version !== 'v1' || rest.length) return new Response(null, { status: 400 })
    if (kind === 'users' && id && !sub) return users[id] ? json(users[id]) : new Response(null, { status: 404 })
    if (kind === 'players' && !id) {
      const at = params.nextKey === undefined ? 0 : pages.findIndex((_, index) => params.nextKey === `page-${index}`)
      const { nextKey, ...query } = params
      if (at < 0 || JSON.stringify(query) !== JSON.stringify({ userId: 'me', limit: '50' })) return new Response(null, { status: 400 })
      const last = at === pages.length - 1
      return json({ data: pages[at], nextKey: last ? (repeatLastCursor ? `page-${at}` : null) : `page-${at + 1}` })
    }
    if (kind === 'events' && id && !sub) return events[id] ? json(events[id]) : new Response(null, { status: 404 })
    if (kind === 'events' && id && sub === 'pairings' && params.eventId === id && params.pairingType === 'Pairing' && params.round)
      return json({ active: rounds(id, Number(params.round)) })
    return new Response(null, { status: 400 })
  })
}

/** An answer that never comes, as BCP stalling; only the request's signal ends it. */
const stall = (signal: AbortSignal | null | undefined) =>
  new Promise<Response>((_, reject) => {
    if (signal?.aborted) reject(signal.reason)
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
  })

/** A run's deadline that passes when the test says, rather than on the clock. */
function controlledBudget() {
  const deadline = new AbortController()
  return { budget: bcpBudget(undefined, deadline.signal), pass: () => deadline.abort() }
}

/** Runs `work` with its waits between retries on fake timers, moving them on until it settles. */
async function withoutWaiting<T>(work: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  let settled = false
  const running = work().finally(() => {
    settled = true
  })
  while (!settled) {
    await vi.advanceTimersByTimeAsync(1_000)
    // Reading a body can take a real turn of the event loop.
    await new Promise((resolve) => setImmediate(resolve))
  }
  return running
}

describe('a BCP user', () => {
  it('is read by id, and labelled by its nickname', async () => {
    serveBcp({ users: { u1: { id: 'u1', bio: 'hello', nickname: ' Warboss ', firstName: 'Ada', lastName: 'Lovelace' } } })
    const found = await bcpUser('u1')
    expect(found && [found.bio, bcpAccountLabel(found)]).toEqual(['hello', 'Warboss'])
  })

  it('is missing when BCP has no such user', async () => {
    serveBcp({})
    expect(await bcpUser('u1')).toBeNull()
  })

  it.each([
    ['an answer it cannot read', () => json({ name: 'no id' })],
    ['a refusal', () => new Response(null, { status: 403 })],
  ])('fails with a bad gateway on %s', async (_case, answer) => {
    serveBcp({ answer })
    await expect(bcpUser('u1')).rejects.toMatchObject({ status: 502 })
  })

  it('fails with a bad gateway, never the raw error, once retries on a dropped network are spent', async () => {
    serveBcp({
      answer: () => {
        throw new TypeError('fetch failed')
      },
    })
    await expect(withoutWaiting(() => bcpUser('u1'))).rejects.toMatchObject({ status: 502 })
  })

  it('asks to try again shortly when BCP stalls past the run’s deadline', async () => {
    const { budget, pass } = controlledBudget()
    serveBcp({
      answer: (_url, signal) => {
        const stalled = stall(signal)
        pass()
        return stalled
      },
    })
    await expect(bcpUser('u1', budget)).rejects.toMatchObject({ status: 503 })
  })

  it.each([
    [{ id: 'u1', firstName: 'Ada', lastName: 'Lovelace' }, 'Ada Lovelace'],
    [{ id: 'u1', nickname: '  ', firstName: null, lastName: null }, 'u1'],
  ])('is labelled by its name, else its id', (account, label) => {
    expect(bcpAccountLabel(account)).toBe(label)
  })
})

const event = (id: string, patch: Record<string, unknown> = {}) => ({
  id,
  eventDate: '2026-04-11T09:00:00.000Z',
  pointsValue: 2000,
  numberOfRounds: 1,
  gameSystemId: BCP_40K,
  doublesEvent: false,
  teamEvent: false,
  ...patch,
})
const table = (id: string, first: string, second: string) => ({
  id,
  isDone: true,
  player1: { user: { id: first } },
  player2: { user: { id: second } },
})
const ids = (battles: { pairing: unknown }[]) => battles.map(({ pairing }) => (pairing as { id: string }).id)
const entries = (...eventIds: string[]) => eventIds.map((eventId) => ({ eventId }))

/** BCP with `count` events for the user on one page, `e0` oldest, each of one round where the user sat at one table. */
function history(count: number, answer?: Bcp['answer']) {
  const eventIds = Array.from({ length: count }, (_, at) => `e${at}`)
  serveBcp({
    pages: [entries(...eventIds)],
    events: Object.fromEntries(eventIds.map((id) => [id, event(id)])),
    rounds: (eventId) => [table(`${eventId}-table`, 'me', 'them')],
    answer,
  })
}

describe('a BCP user’s tables', () => {
  it('pages through every event, newest first, and keeps only tables the user sat at in importable events', async () => {
    serveBcp({
      pages: [entries('old', 'doubles', 'old'), entries('other', 'new')],
      events: {
        old: event('old', { numberOfRounds: 2 }),
        doubles: event('doubles', { doublesEvent: true }),
        other: event('other', { gameSystemId: 'aos' }),
        new: event('new'),
      },
      rounds: (eventId, round) => [table(`${eventId}-${round}-a`, 'me', 'them'), table(`${eventId}-${round}-b`, 'x', 'y')],
    })
    const { battles, truncated } = await bcpBattles('me')
    // Tables of events whose games cannot come across are never read, so none of theirs are here.
    expect([ids(battles), truncated]).toEqual([['new-1-a', 'old-1-a', 'old-2-a'], false])
    expect(battles.map((battle) => battle.event.id)).toEqual(['new', 'old', 'old'])
  })

  it('reads past an entry or a table BCP records oddly', async () => {
    serveBcp({
      pages: [[{ eventId: 7 }, null, 'e0', { eventId: 'e1' }]],
      events: { e1: event('e1') },
      rounds: () => [{ id: 'odd', player1: { user: 'someone' } }, { player2: 7 }, null, 'table', table('mine', 'them', 'me')],
    })
    expect(ids((await bcpBattles('me')).battles)).toEqual(['mine'])
  })

  it('leaves out only the event or round BCP fails to answer', async () => {
    serveBcp({
      pages: [entries('gone', 'refused', 'rounds')],
      events: { refused: event('refused'), rounds: event('rounds', { numberOfRounds: 3 }) },
      rounds: (eventId, round) => [table(`${eventId}-${round}`, 'me', 'them')],
      answer: (url) =>
        url.pathname === '/v1/events/refused' || (url.pathname === '/v1/events/rounds/pairings' && url.searchParams.get('round') === '2')
          ? new Response(null, { status: 403 })
          : null,
    })
    const { battles, truncated } = await bcpBattles('me')
    expect([ids(battles), truncated]).toEqual([['rounds-1', 'rounds-3'], false])
  })

  it('fails with a bad gateway when BCP has no history to page, rather than finding no games', async () => {
    serveBcp({ answer: (url) => (url.pathname === '/v1/players' ? new Response(null, { status: 404 }) : null) })
    await expect(bcpBattles('me')).rejects.toMatchObject({ status: 502 })
  })

  it('stops paging when BCP hands back a cursor it already gave, and says it left events out', async () => {
    serveBcp({
      pages: [entries('e0'), entries('e1')],
      repeatLastCursor: true,
      events: { e0: event('e0'), e1: event('e1') },
      rounds: (eventId) => [table(`${eventId}-table`, 'me', 'them')],
    })
    const { battles, truncated } = await bcpBattles('me')
    expect([ids(battles), truncated]).toEqual([['e1-table', 'e0-table'], true])
  })

  it('stops finding events after its last page, keeping the rest of its budget to read them', async () => {
    const pages = Array.from({ length: 12 }, (_, page) => entries(`e${page}`))
    serveBcp({
      pages,
      events: Object.fromEntries(pages.flat().map(({ eventId }) => [eventId, event(eventId)])),
      rounds: (eventId) => [table(`${eventId}-table`, 'me', 'them')],
    })
    const { battles, truncated } = await bcpBattles('me')
    expect([ids(battles), truncated]).toEqual([Array.from({ length: 10 }, (_, at) => `e${9 - at}-table`), true])
  })

  it('stops at its request budget, newest events in, and says the run was cut short', async () => {
    history(40)
    const budget = bcpBudget()
    const { battles, truncated } = await bcpBattles('me', budget)
    expect([budget.requests, truncated]).toEqual([60, true])
    // One page, then an event and its round for each event read.
    expect(ids(battles)).toEqual(Array.from({ length: 29 }, (_, at) => `e${39 - at}-table`))
  })

  it('counts each retry against its request budget', async () => {
    let answered = 0
    // Past the 58th request BCP only answers to slow down, which the import retries.
    history(40, () => (++answered > 58 ? new Response(null, { status: 429 }) : null))
    const budget = bcpBudget()
    const { battles, truncated } = await withoutWaiting(() => bcpBattles('me', budget))
    expect([budget.requests, truncated, ids(battles).length]).toEqual([60, true, 28])
  })

  it('keeps the tables it read when the run’s deadline passes mid-history', async () => {
    const { budget, pass } = controlledBudget()
    // BCP stalls on every event past the newest, until the run's deadline ends the request.
    history(3, (url, signal) => {
      if (!url.pathname.startsWith('/v1/events/e1')) return null
      const stalled = stall(signal)
      pass()
      return stalled
    })
    const { battles, truncated } = await bcpBattles('me', budget)
    expect([ids(battles), truncated]).toEqual([['e2-table'], true])
  })

  it('asks to try again shortly when its deadline passes before it reads any event', async () => {
    const { budget, pass } = controlledBudget()
    history(3, (url, signal) => {
      if (url.pathname !== '/v1/players') return null
      const stalled = stall(signal)
      pass()
      return stalled
    })
    await expect(bcpBattles('me', budget)).rejects.toMatchObject({ status: 503 })
  })
})

describe('the code that proves a BCP account', () => {
  it('is random and stays the same while it lasts', () => {
    const code = issueBcpChallenge('player-1', 'bcp-me')
    expect(code).toMatch(/^praetorium-[0-9a-f]{16}$/)
    expect(issueBcpChallenge('player-1', 'bcp-me')).toBe(code)
    expect(issueBcpChallenge('player-2', 'bcp-me')).not.toBe(code)
  })

  it('proves only the account it was shown for, to the player it was shown to', () => {
    const code = issueBcpChallenge('player-1', 'bcp-me')
    const bio = `GT regular ${code}`
    expect(matchesBcpChallenge('player-1', 'bcp-me', bio)).toBe(true)
    expect(matchesBcpChallenge('player-1', 'bcp-me', 'GT regular')).toBe(false)
    expect(matchesBcpChallenge('player-1', 'bcp-other', bio)).toBe(false)
    expect(matchesBcpChallenge('player-2', 'bcp-me', bio)).toBe(false)
  })

  it('stops proving anything once the player asks for a code for another account', () => {
    const code = issueBcpChallenge('player-1', 'bcp-me')
    issueBcpChallenge('player-1', 'bcp-other')
    expect(matchesBcpChallenge('player-1', 'bcp-me', code)).toBe(false)
  })

  it('lasts 30 minutes', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const code = issueBcpChallenge('player-1', 'bcp-me')
    vi.advanceTimersByTime(30 * 60_000 - 1)
    expect(matchesBcpChallenge('player-1', 'bcp-me', code)).toBe(true)
    vi.advanceTimersByTime(1)
    expect(matchesBcpChallenge('player-1', 'bcp-me', code)).toBe(false)
    expect(issueBcpChallenge('player-1', 'bcp-me')).not.toBe(code)
  })

  it('is dropped for every player once the account is linked', () => {
    const [first, second, other] = [
      issueBcpChallenge('player-1', 'bcp-me'),
      issueBcpChallenge('player-2', 'bcp-me'),
      issueBcpChallenge('player-3', 'bcp-other'),
    ]
    invalidateBcpChallenges('bcp-me')
    expect([
      matchesBcpChallenge('player-1', 'bcp-me', first),
      matchesBcpChallenge('player-2', 'bcp-me', second),
      matchesBcpChallenge('player-3', 'bcp-other', other),
    ]).toEqual([false, false, true])
  })
})
