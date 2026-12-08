import { afterEach, describe, expect, it, vi } from 'vitest'
import { BCP_40K } from '../core/bcpBattle'
import { bcpAccountLabel, bcpBattles, bcpUser } from './bcp'

afterEach(() => vi.unstubAllGlobals())

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** Answers BCP's paths from `routes`, by path and query, and records each one asked for. */
function serve(routes: (url: URL) => Response) {
  const fetch = vi.fn(async (input: string | URL) => routes(new URL(String(input))))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('a BCP user', () => {
  it('reads a user by id, with the client headers BCP’s web app sends', async () => {
    const fetch = serve(() => json({ id: 'u1', bio: 'hello', nickname: ' Warboss ', firstName: 'Ada', lastName: 'Lovelace' }))
    const found = await bcpUser('u1')
    expect(found && bcpAccountLabel(found)).toBe('Warboss')
    expect(fetch.mock.calls[0]![0]).toBe('https://newprod-api.bestcoastpairings.com/v1/users/u1')
    expect(fetch.mock.calls[0]![1]).toMatchObject({ headers: { 'client-id': 'web-app', env: 'bcp' } })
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
  round: 1,
  isDone: true,
  player1: { id: `${id}-1`, user: { id: first } },
  player2: { id: `${id}-2`, user: { id: second } },
})

describe('a BCP user’s tables', () => {
  it('pages through every event, newest first, and keeps only tables the user sat at in importable events', async () => {
    const events: Record<string, object> = {
      old: event('old', { numberOfRounds: 2 }),
      doubles: event('doubles', { doublesEvent: true }),
      other: event('other', { gameSystemId: 'aos' }),
      new: event('new'),
    }
    const fetch = serve((url) => {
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
    expect([battles.map(({ pairing }) => (pairing as { id: string }).id), truncated]).toEqual([['new-1-a', 'old-1-a', 'old-2-a'], false])
    expect(fetch.mock.calls.map(([input]) => String(input).replace('https://newprod-api.bestcoastpairings.com/v1', ''))).toEqual([
      '/players?userId=me&limit=50',
      '/players?userId=me&limit=50&nextKey=page-2',
      '/events/new',
      '/events/new/pairings?eventId=new&round=1&pairingType=Pairing',
      '/events/other',
      '/events/doubles',
      '/events/old',
      '/events/old/pairings?eventId=old&round=1&pairingType=Pairing',
      '/events/old/pairings?eventId=old&round=2&pairingType=Pairing',
    ])
  })

  it('stops paging when BCP hands back a cursor it already gave', async () => {
    const fetch = serve(() => json({ data: [], nextKey: 'again' }))
    expect(await bcpBattles('me')).toEqual({ battles: [], truncated: false })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('stops at its request budget and says the run was cut short', async () => {
    const fetch = serve((url) => {
      if (url.pathname === '/v1/players') return json({ data: Array.from({ length: 40 }, (_, at) => ({ eventId: `e${at}` })) })
      const [, , , eventId, pairings] = url.pathname.split('/')
      return pairings ? json({ active: [table(`${eventId}-table`, 'me', 'them')] }) : json(event(eventId!))
    })
    const { battles, truncated } = await bcpBattles('me')
    expect([fetch.mock.calls.length, truncated]).toEqual([60, true])
    expect((battles[0]!.pairing as { id: string }).id).toBe('e39-table')
  })
})
