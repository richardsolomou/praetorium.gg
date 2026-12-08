import { afterEach, describe, expect, it, vi } from 'vitest'
import { BCP_40K } from '../core/bcpBattle'
import { bcpAccountLabel, bcpBattles, bcpBudget, bcpUser, clearBcpChallenges, issueBcpChallenge, matchBcpChallenge } from './bcp'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  clearBcpChallenges()
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

type Answer = Response | Promise<Response> | null | undefined
type Bcp = {
  users?: Record<string, object>
  /** The user's registrations, oldest first, which BCP pages by the `limit` asked for. */
  registrations?: unknown[]
  /**
   * In place of `registrations`, the pages BCP answers whatever `limit` is asked for, for histories
   * paged oddly or finely; every page past the first is asked for by the last one's cursor, and
   * one holding more than the `limit` asked for is refused.
   */
  pages?: unknown[][]
  /** With `pages`, a cursor for the last page too, as BCP handing one back twice. */
  repeatLastCursor?: boolean
  /** A user other than `me` whose history is paged. */
  userId?: string
  events?: Record<string, object>
  /** The tables of one round of an event. */
  rounds?: (eventId: string, round: number) => unknown[]
  /** Answers a request before the rest, as BCP failing or stalling there. */
  answer?: (url: URL, signal: AbortSignal | null | undefined) => Answer
}

/**
 * BCP's web-app API as an import reads it. A request off its contract, such as one without the
 * web app's client headers or with a cursor BCP never gave, is refused, which fails the import.
 * `received` counts every request that reaches it, retries included.
 */
function serveBcp({
  users = {},
  registrations = [],
  pages,
  repeatLastCursor = false,
  userId = 'me',
  events = {},
  rounds = () => [],
  answer,
}: Bcp) {
  const served = { received: 0, registrations: [] as unknown[] }
  /** The cursors handed out for `registrations`: the offset of the next page. */
  const offsets = new Set<string>()
  /** Answers a page of registrations, noting each one served. */
  const page = (data: unknown[], nextKey: string | null) => {
    served.registrations.push(...data)
    return json({ data, nextKey })
  }
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    served.received++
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
    const param = (name: string) => url.searchParams.get(name)
    const [, version, kind, id, sub, ...rest] = url.pathname.split('/')
    if (version !== 'v1' || rest.length) return new Response(null, { status: 400 })
    if (kind === 'users' && id && !sub) return users[id] ? json(users[id]) : new Response(null, { status: 404 })
    if (kind === 'players' && !id) {
      const cursor = param('nextKey')
      const known = new Set(['userId', 'limit', 'nextKey'])
      const limit = Number(param('limit'))
      if (
        param('userId') !== userId ||
        !/^[1-9]\d*$/.test(param('limit') ?? '') ||
        limit > 100 ||
        [...url.searchParams.keys()].some((key) => !known.has(key))
      )
        return new Response(null, { status: 400 })
      if (!pages) {
        if (cursor !== null && !offsets.has(cursor)) return new Response(null, { status: 400 })
        const offset = cursor === null ? 0 : Number(cursor)
        const end = offset + limit
        const nextKey = end < registrations.length ? String(end) : null
        if (nextKey) offsets.add(nextKey)
        return page(registrations.slice(offset, end), nextKey)
      }
      const at = cursor === null ? 0 : pages.findIndex((_, index) => cursor === `page-${index}`)
      if (at < 0 || pages[at]!.length > limit) return new Response(null, { status: 400 })
      const last = at === pages.length - 1
      return page(pages[at]!, last ? (repeatLastCursor ? `page-${at}` : null) : `page-${at + 1}`)
    }
    if (kind === 'events' && id && !sub) return events[id] ? json(events[id]) : new Response(null, { status: 404 })
    if (kind === 'events' && id && sub === 'pairings' && param('eventId') === id && param('pairingType') === 'Pairing' && param('round'))
      return json({ active: rounds(id, Number(param('round'))) })
    return new Response(null, { status: 400 })
  })
  return served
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
  // Both outcomes are caught as they come, so a failure waits for the loop rather than going unhandled.
  const state: { outcome?: { value: T } | { error: unknown } } = {}
  void work().then(
    (value) => {
      state.outcome = { value }
    },
    (error: unknown) => {
      state.outcome = { error }
    },
  )
  while (!state.outcome) {
    await vi.advanceTimersByTimeAsync(1_000)
    // Reading a body can take a real turn of the event loop.
    await new Promise((resolve) => setImmediate(resolve))
  }
  if ('error' in state.outcome) throw state.outcome.error
  return state.outcome.value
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
  return serveBcp({
    registrations: entries(...eventIds),
    events: Object.fromEntries(eventIds.map((id) => [id, event(id)])),
    rounds: (eventId) => [table(`${eventId}-table`, 'me', 'them')],
    answer,
  })
}

describe('a BCP user’s tables', () => {
  it('pages through every event, newest first, and keeps only tables the user sat at in importable events', async () => {
    serveBcp({
      registrations: entries('old', 'doubles', 'old', 'other', 'new'),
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

  /** BCP answering `path` with `answer`, and the rest as it should. */
  const answering = (path: string, answer: () => Response) => (url: URL) => (url.pathname === path ? answer() : null)
  const refused = () => new Response(null, { status: 403 })
  const gone = () => new Response(null, { status: 404 })
  const round = (row: unknown) => () => json({ active: [table('mine', 'me', 'them'), row] })

  it('passes over registrations that name no event, as BCP lists team and standalone ones', async () => {
    serveBcp({
      // Shaped as BCP answers them: each carries its own id and its player's, and the team or list it is for.
      registrations: [{ id: 'r1', userId: 'me', teamId: 't1' }, { eventId: 'e0' }, { id: 'r2', userId: 'me', eventId: null, listId: 'l1' }],
      events: { e0: event('e0') },
      rounds: (eventId) => [table(`${eventId}-table`, 'me', 'them')],
    })
    const { battles, truncated, leftOut } = await bcpBattles('me')
    expect([ids(battles), truncated, leftOut]).toEqual([['e0-table'], false, false])
  })

  it.each([
    ['names its event oddly', { id: 'r1', userId: 'me', eventId: 7 }],
    ['is empty', {}],
    ['is nothing', null],
    ['is not a registration', 'e0'],
  ])('passes over a registration that %s, keeping the rest of its page and the pages before it', async (_case, odd) => {
    serveBcp({
      pages: [entries('e0'), [{ eventId: 'e1' }, odd, { eventId: 'e2' }]],
      events: { e0: event('e0'), e1: event('e1'), e2: event('e2') },
      rounds: (eventId) => [table(`${eventId}-table`, 'me', 'them')],
    })
    const { battles, truncated, leftOut } = await bcpBattles('me')
    expect([ids(battles), truncated, leftOut]).toEqual([['e2-table', 'e1-table', 'e0-table'], false, true])
  })

  it('fails with a bad gateway when no registration on a page reads, rather than finding no games', async () => {
    serveBcp({ registrations: [{}] })
    await expect(bcpBattles('me')).rejects.toMatchObject({ status: 502 })
  })

  it.each([
    ['refuses an event', answering('/v1/events/e0', refused)],
    ['no longer has an event', answering('/v1/events/e0', gone)],
    ['answers an event with nothing', answering('/v1/events/e0', () => json(null))],
    ['refuses a round', answering('/v1/events/e0/pairings', refused)],
    ['no longer has a round', answering('/v1/events/e0/pairings', gone)],
    ['answers a round with no tables to read', answering('/v1/events/e0/pairings', () => json({ active: [null, { id: 7 }] }))],
  ])('keeps the history it read, saying it left games out, when BCP %s', async (_case, answer) => {
    history(2, answer)
    const { battles, truncated, leftOut } = await bcpBattles('me')
    expect([ids(battles), truncated, leftOut]).toEqual([['e1-table'], false, true])
  })

  it.each([
    ['answers a table with nothing', round(null)],
    ['answers an empty table', round({})],
    ['records a seat oddly', round({ id: 'odd', player1: { user: 'someone' } })],
    ['names neither seat', round({ id: 'odd', isDone: true })],
  ])('passes over one table, keeping the rest of its round, when BCP %s', async (_case, answer) => {
    history(2, answering('/v1/events/e0/pairings', answer))
    const { battles, truncated, leftOut } = await bcpBattles('me')
    expect([ids(battles), truncated, leftOut]).toEqual([['e1-table', 'mine'], false, true])
  })

  it.each([
    ['nobody in either seat', { id: 'empty', player1: null, player2: null }],
    ['nobody in its first seat, and no second seat named', { id: 'empty', player1: null }],
  ])('reads a round where a table has %s', async (_case, row) => {
    history(1, answering('/v1/events/e0/pairings', round(row)))
    const { battles, truncated, leftOut } = await bcpBattles('me')
    expect([ids(battles), truncated, leftOut]).toEqual([['mine'], false, false])
  })

  it.each([
    ['refuses its only event', answering('/v1/events/e0', refused)],
    ['refuses its only round', answering('/v1/events/e0/pairings', refused)],
    ['answers its only round with no tables to read', answering('/v1/events/e0/pairings', () => json({ active: [{}, { id: 7 }] }))],
    [
      'answers its only round with tables naming neither seat',
      answering('/v1/events/e0/pairings', () => json({ active: [{ id: 't1', isDone: true }] })),
    ],
  ])('fails with a bad gateway when BCP %s, rather than link a history it never read', async (_case, answer) => {
    history(1, answer)
    await expect(bcpBattles('me')).rejects.toMatchObject({ status: 502 })
  })

  it('finds no games, rather than failing, when the only events are ones BCP no longer has or that are not 40k', async () => {
    serveBcp({ registrations: entries('deleted', 'other'), events: { other: event('other', { gameSystemId: 'aos' }) } })
    expect(await bcpBattles('me')).toEqual({ battles: [], truncated: false, leftOut: true })
  })

  it('finds a whole history that ends on an empty page, whatever cursor comes with it', async () => {
    serveBcp({
      pages: [entries('e0'), []],
      repeatLastCursor: true,
      events: { e0: event('e0') },
      rounds: (eventId) => [table(`${eventId}-table`, 'me', 'them')],
    })
    const { battles, truncated } = await bcpBattles('me')
    expect([ids(battles), truncated]).toEqual([['e0-table'], false])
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
    let finding = 0
    // Three rounds to an event take four requests to read, so even finding events ten pages of two at a
    // time, 20 events, leaves more to read than the budget allows.
    const eventIds = Array.from({ length: 40 }, (_, at) => `e${at}`)
    const bcp = serveBcp({
      registrations: entries(...eventIds),
      events: Object.fromEntries(eventIds.map((id) => [id, event(id, { numberOfRounds: 3 })])),
      rounds: (eventId, number) => [table(`${eventId}-${number}`, 'me', 'them')],
      answer: (url) => {
        if (url.pathname === '/v1/players') finding++
        return null
      },
    })
    const { battles, truncated } = await bcpBattles('me')
    expect([bcp.received, truncated]).toEqual([60, true])
    // The pages, then for each event read, newest of those found first, the event and each of its rounds while requests last.
    const left = 60 - finding
    const found = bcp.registrations.map((registration) => (registration as { eventId: string }).eventId)
    expect(ids(battles)).toEqual(
      found
        .toReversed()
        .flatMap((eventId, at) => [1, 2, 3].filter((number) => at * 4 + 1 + number <= left).map((number) => `${eventId}-${number}`)),
    )
  })

  it('counts each retry against its request budget', async () => {
    let answered = 0
    let finding = 0
    // Past the 58th request BCP only answers to slow down, which the import retries.
    const bcp = history(40, (url) => {
      if (url.pathname === '/v1/players') finding++
      return ++answered > 58 ? new Response(null, { status: 429 }) : null
    })
    const { battles, truncated } = await withoutWaiting(() => bcpBattles('me'))
    // The 58 answered requests hold the pages and an event and its round for each event read; the next event's round is refused.
    expect([bcp.received, truncated, ids(battles).length]).toEqual([60, true, Math.floor((58 - finding) / 2)])
  })

  it('spends no more than half its requests finding events, retries included, and reads them with the rest', async () => {
    const pages = Array.from({ length: 12 }, (_, page) => entries(`e${page}`))
    const tries = new Map<string, number>()
    let finding = 0
    serveBcp({
      pages,
      events: Object.fromEntries(pages.flat().map(({ eventId }) => [eventId, event(eventId)])),
      rounds: (eventId) => [table(`${eventId}-table`, 'me', 'them')],
      // BCP asks the import to slow down twice for every page before it answers.
      answer: (url) => {
        if (url.pathname !== '/v1/players') return null
        finding++
        const tried = (tries.get(url.search) ?? 0) + 1
        tries.set(url.search, tried)
        return tried < 3 ? new Response(null, { status: 429 }) : null
      },
    })
    const { battles, truncated } = await withoutWaiting(() => bcpBattles('me'))
    expect([finding, ids(battles).length, truncated]).toEqual([30, 10, true])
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

  it('keeps the round it read when the deadline passes in the next round of the only event', async () => {
    const { budget, pass } = controlledBudget()
    serveBcp({
      registrations: entries('e0'),
      events: { e0: event('e0', { numberOfRounds: 2 }) },
      rounds: (eventId, number) => [table(`${eventId}-${number}`, 'me', 'them')],
      answer: (url, signal) => {
        if (url.searchParams.get('round') !== '2') return null
        const stalled = stall(signal)
        pass()
        return stalled
      },
    })
    const { battles, truncated } = await bcpBattles('me', budget)
    expect([ids(battles), truncated]).toEqual([['e0-1'], true])
  })

  it('asks to try again shortly when its deadline passes after an event that is not 40k, before it reads any round', async () => {
    const { budget, pass } = controlledBudget()
    serveBcp({
      registrations: entries('forty', 'other'),
      events: { forty: event('forty'), other: event('other', { gameSystemId: 'aos' }) },
      rounds: (eventId) => [table(`${eventId}-table`, 'me', 'them')],
      answer: (url, signal) => {
        if (url.pathname !== '/v1/events/forty') return null
        const stalled = stall(signal)
        pass()
        return stalled
      },
    })
    await expect(bcpBattles('me', budget)).rejects.toMatchObject({ status: 503 })
  })
})

/** The link state of an account nobody ever linked, with its player holding no account either. */
const unlinked = { revision: '0', owner: null, userPlayerId: null, userRevision: '0' }

/** Whether `bio` proves `bcpUserId` is the player's, by the code they were shown for it. */
const matched = (userId: string, bcpUserId: string, bio: string) => matchBcpChallenge(userId, bcpUserId, bio) !== null

describe('the code that proves a BCP account', () => {
  it('is random and stays the same while it lasts', () => {
    const code = issueBcpChallenge('player-1', 'bcp-me', unlinked)
    expect(code).toMatch(/^praetorium-[0-9a-f]{16}$/)
    expect(issueBcpChallenge('player-1', 'bcp-me', unlinked)).toBe(code)
    expect(issueBcpChallenge('player-2', 'bcp-me', unlinked)).not.toBe(code)
  })

  it('proves only the account it was shown for, to the player it was shown to', () => {
    const code = issueBcpChallenge('player-1', 'bcp-me', unlinked)
    const bio = `GT regular ${code}`
    expect(matched('player-1', 'bcp-me', bio)).toBe(true)
    expect(matched('player-1', 'bcp-me', 'GT regular')).toBe(false)
    expect(matched('player-1', 'bcp-other', bio)).toBe(false)
    expect(matched('player-2', 'bcp-me', bio)).toBe(false)
  })

  it('stops proving anything once the player asks for a code for another account', () => {
    const code = issueBcpChallenge('player-1', 'bcp-me', unlinked)
    issueBcpChallenge('player-1', 'bcp-other', unlinked)
    expect(matched('player-1', 'bcp-me', code)).toBe(false)
  })

  it.each([
    ['the account is linked', { ...unlinked, revision: '1', owner: 'player-2' }],
    ['its holder is dropped', { ...unlinked, owner: 'player-2' }],
    ['the player links another account', { ...unlinked, userPlayerId: 'bcp-other', userRevision: '1' }],
    ['the player switches accounts and back', { ...unlinked, userRevision: '2' }],
  ])('is shown afresh, bound to the link state now, once %s', (_case, linked) => {
    const code = issueBcpChallenge('player-1', 'bcp-me', unlinked)
    const again = issueBcpChallenge('player-1', 'bcp-me', linked)
    expect(again).not.toBe(code)
    expect([matchBcpChallenge('player-1', 'bcp-me', code), matchBcpChallenge('player-1', 'bcp-me', again)]).toEqual([
      null,
      { code: again, expectedLink: linked },
    ])
  })

  it('lasts 30 minutes', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const code = issueBcpChallenge('player-1', 'bcp-me', unlinked)
    vi.advanceTimersByTime(30 * 60_000 - 1)
    expect(matched('player-1', 'bcp-me', code)).toBe(true)
    vi.advanceTimersByTime(1)
    expect(matched('player-1', 'bcp-me', code)).toBe(false)
    expect(issueBcpChallenge('player-1', 'bcp-me', unlinked)).not.toBe(code)
  })
})
