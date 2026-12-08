import { afterEach, describe, expect, it, vi } from 'vitest'
import { BCP_40K } from '../core/bcpBattle'
import { bcpAccountLabel, bcpBattles, bcpBudget, bcpUser } from './bcp'

afterEach(() => vi.unstubAllGlobals())

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** Answers BCP's paths from `routes`, and keeps every request asked for, retries included. */
function serve(routes: (url: URL, signal: AbortSignal | null | undefined) => Response | Promise<Response>) {
  const asked: { url: URL; headers: unknown }[] = []
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    asked.push({ url, headers: init?.headers })
    return routes(url, init?.signal)
  })
  return asked
}

/** An answer that never comes, as BCP stalling; only the request's signal ends it. */
const stall = (signal: AbortSignal | null | undefined) =>
  new Promise<Response>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }))

describe('a BCP user', () => {
  it('reads a user by id, with the client headers BCP’s web app sends', async () => {
    const asked = serve(() => json({ id: 'u1', bio: 'hello', nickname: ' Warboss ', firstName: 'Ada', lastName: 'Lovelace' }))
    const found = await bcpUser('u1')
    expect(found && bcpAccountLabel(found)).toBe('Warboss')
    expect(asked.map(({ url }) => url.href)).toEqual(['https://newprod-api.bestcoastpairings.com/v1/users/u1'])
    expect(asked[0]!.headers).toMatchObject({ 'client-id': 'web-app', env: 'bcp' })
  })

  it('is missing when BCP has no such user', async () => {
    serve(() => new Response(null, { status: 404 }))
    expect(await bcpUser('u1')).toBeNull()
  })

  it.each([
    ['an answer it cannot read', () => json({ name: 'no id' })],
    ['a refusal', () => new Response(null, { status: 403 })],
  ])('fails with a bad gateway on %s', async (_case, answer) => {
    serve(answer)
    await expect(bcpUser('u1')).rejects.toMatchObject({ status: 502 })
  })

  it('asks to try again shortly when BCP stalls past the run’s deadline', async () => {
    serve((_url, signal) => stall(signal))
    await expect(bcpUser('u1', bcpBudget(undefined, 50))).rejects.toMatchObject({ status: 503 })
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

/** BCP with `count` events for the user, `e0` oldest, each of one round where the user sat at one table. */
function history(
  count: number,
  answer: (url: URL, signal: AbortSignal | null | undefined) => Response | Promise<Response> | null = () => null,
) {
  return serve((url, signal) => {
    const answered = answer(url, signal)
    if (answered) return answered
    if (url.pathname === '/v1/players') return json({ data: Array.from({ length: count }, (_, at) => ({ eventId: `e${at}` })) })
    const [, , , eventId, pairings] = url.pathname.split('/')
    return pairings ? json({ active: [table(`${eventId}-table`, 'me', 'them')] }) : json(event(eventId!))
  })
}

describe('a BCP user’s tables', () => {
  it('pages through every event, newest first, and keeps only tables the user sat at in importable events', async () => {
    const events: Record<string, object> = {
      old: event('old', { numberOfRounds: 2 }),
      doubles: event('doubles', { doublesEvent: true }),
      other: event('other', { gameSystemId: 'aos' }),
      new: event('new'),
    }
    const asked = serve((url) => {
      if (url.pathname === '/v1/players')
        return url.searchParams.get('nextKey')
          ? json({ data: [{ eventId: 'other' }, { eventId: 'new' }], nextKey: null })
          : json({ data: [{ eventId: 'old' }, { eventId: 'doubles' }, { eventId: 'old' }], nextKey: 'page-2' })
      const [, , , eventId, pairings] = url.pathname.split('/')
      if (!pairings) return json(events[eventId!])
      const round = url.searchParams.get('round')
      return json({ active: [table(`${eventId}-${round}-a`, 'me', 'them'), table(`${eventId}-${round}-b`, 'x', 'y')] })
    })
    const { battles, truncated } = await bcpBattles('me')
    expect([ids(battles), truncated]).toEqual([['new-1-a', 'old-1-a', 'old-2-a'], false])
    expect(battles.map((battle) => battle.event.id)).toEqual(['new', 'old', 'old'])

    const pages = asked.filter(({ url }) => url.pathname === '/v1/players').map(({ url }) => Object.fromEntries(url.searchParams))
    expect(pages).toEqual([
      { userId: 'me', limit: '50' },
      { userId: 'me', limit: '50', nextKey: 'page-2' },
    ])
    const rounds = asked
      .filter(({ url }) => url.pathname.endsWith('/pairings'))
      .map(({ url }) => [url.pathname, Object.fromEntries(url.searchParams)])
    expect(rounds).toEqual(
      expect.arrayContaining([
        ['/v1/events/new/pairings', { eventId: 'new', round: '1', pairingType: 'Pairing' }],
        ['/v1/events/old/pairings', { eventId: 'old', round: '1', pairingType: 'Pairing' }],
        ['/v1/events/old/pairings', { eventId: 'old', round: '2', pairingType: 'Pairing' }],
      ]),
    )
    // Tables are never asked for in events whose games cannot come across.
    expect(rounds).toHaveLength(3)
  })

  it('stops paging when BCP hands back a cursor it already gave', async () => {
    const asked = serve(() => json({ data: [], nextKey: 'again' }))
    expect(await bcpBattles('me')).toEqual({ battles: [], truncated: false })
    expect(asked).toHaveLength(2)
  })

  it('stops at its request budget, newest events in, and says the run was cut short', async () => {
    const asked = history(40)
    const { battles, truncated } = await bcpBattles('me')
    expect([asked.length, truncated]).toEqual([60, true])
    expect(ids(battles).slice(0, 2)).toEqual(['e39-table', 'e38-table'])
  })

  it('counts each retry against its request budget', async () => {
    let answered = 0
    // Past the 58th request BCP only answers to slow down, which the import retries.
    const asked = history(40, () => (++answered > 58 ? new Response(null, { status: 429 }) : null))
    const { battles, truncated } = await bcpBattles('me')
    expect([asked.length, truncated]).toEqual([60, true])
    expect(ids(battles)[0]).toBe('e39-table')
  })

  it('keeps the tables it read when the run’s deadline passes mid-history', async () => {
    // BCP stalls on every event past the newest, until the run's deadline ends the request.
    history(3, (url, signal) => (url.pathname.startsWith('/v1/events/e1') ? stall(signal) : null))
    const { battles, truncated } = await bcpBattles('me', bcpBudget(undefined, 200))
    expect([ids(battles), truncated]).toEqual([['e2-table'], true])
  })
})
