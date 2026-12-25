import { afterEach, expect, it, vi } from 'vitest'
import { LISTHAMMER_FACTIONS, listhammerEvents, listhammerLists } from './listhammerLists'
import { factionPage } from './listhammerLists.fixtures'

// The pauses between requests are real time the tests have no use for.
vi.mock(import('node:timers/promises'), async (original) => ({
  ...(await original()),
  setTimeout: (async () => undefined) as unknown as typeof import('node:timers/promises').setTimeout,
}))

const row = (listId: string, startDate: string, changed: object = {}) => ({
  eventId: 'aB1BPLPfmcjU',
  eventUid: 'a7ed08176ce69032fb',
  eventName: 'Open',
  startDate,
  numberOfRounds: 5,
  numberOfPlayers: 40,
  listId,
  listText: `List ${listId}`,
  playerName: 'A Player',
  wins: 5,
  losses: 0,
  draws: 0,
  ...changed,
})

/** Answers the first faction with this page and the rest with one list of their own. */
function serve(first: Response) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const { pathname } = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    if (pathname === `/factions/${LISTHAMMER_FACTIONS[0]}`) return first
    return new Response(factionPage([row(pathname, '2026-12-01')]))
  })
}
const read = (held: Parameters<typeof listhammerLists>[0] = []) => listhammerLists(held, async () => undefined)
const ofFirst = ({ pages }: Awaited<ReturnType<typeof read>>) => pages.lists.filter(({ faction }) => faction === LISTHAMMER_FACTIONS[0])

afterEach(() => {
  vi.restoreAllMocks()
})

it('keeps lists a page has scrolled past, and drops a newer one it no longer shows', async () => {
  serve(new Response(factionPage([row('older', '2026-11-01'), row('lost-since', '2026-12-12')])))
  const before = await read()
  serve(new Response(factionPage([row('newest', '2026-12-19'), row('oldest-shown', '2026-12-05')])))
  const after = await read(before.pages.lists)

  expect(ofFirst(after).map(({ event }) => event.date)).toEqual(['2026-11-01', '2026-12-19', '2026-12-05'])
})

it('leaves out a player still part way through an event, and names the event by the platform that ran it', async () => {
  const rows = [
    row('playing', '2026-12-19', { wins: 3 }),
    row('bcp', '2026-12-19'),
    row('mhq', '2026-12-19', { eventId: 'mhq:noel-2026-12-19' }),
    row('other', '2026-12-19', { eventId: 'veizla:694' }),
  ]
  serve(new Response(factionPage(rows)))
  const found = ofFirst(await read())

  expect(listhammerEvents(found).map(({ url }) => url)).toEqual([
    'https://www.bestcoastpairings.com/event/aB1BPLPfmcjU',
    'https://miniheadquarters.com/tournaments/individual/results/noel-2026-12-19',
    'https://listhammer.info/events/a7ed08176ce69032fb',
  ])
  expect(JSON.stringify(found)).not.toContain('A Player')
})

it('keeps what it holds and reports the failure when a page changes shape', async () => {
  serve(new Response(factionPage([row('held', '2026-12-19')])))
  const before = await read()
  serve(new Response('<html>Redesigned</html>'))
  const after = await read(before.pages.lists)

  expect(ofFirst(after)).toEqual(ofFirst(before))
  expect(after.failure).toBeInstanceOf(Error)
})

it('adds what it can read beside a list it can’t, and drops none it holds', async () => {
  serve(new Response(factionPage([row('held', '2026-12-12')])))
  const before = await read()
  serve(new Response(factionPage([row('held', '2026-12-12', { numberOfPlayers: null }), row('older', '2026-11-01')])))
  const after = await read(before.pages.lists)

  expect(ofFirst(after).map(({ event }) => event.date)).toEqual(['2026-12-12', '2026-11-01'])
  expect(after.failure).toBeInstanceOf(Error)
})
