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
const read = (lists: Parameters<typeof listhammerLists>[0]['lists'] = []) =>
  listhammerLists({ lists, readOn: {}, triedOn: {} }, async () => undefined)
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

it('passes over a player who submitted no list', async () => {
  serve(new Response(factionPage([row('listed', '2026-12-19'), row('none', '2026-12-19', { listId: null, listText: null })])))
  const found = await read()

  expect(ofFirst(found)).toHaveLength(1)
  expect(found.failure).toBeNull()
})

it('adds what it can read beside a list it can’t, and drops none it holds', async () => {
  serve(new Response(factionPage([row('held', '2026-12-12')])))
  const before = await read()
  serve(new Response(factionPage([row('held', '2026-12-12', { numberOfPlayers: null }), row('older', '2026-11-01')])))
  const after = await read(before.pages.lists)

  expect(ofFirst(after).map(({ event }) => event.date)).toEqual(['2026-12-12', '2026-11-01'])
  expect(after.failure).toBeInstanceOf(Error)
})

it('catches up once a day by Detachment, then its Force dispositions, only where the pages above don’t reach far enough', async () => {
  const [faction] = LISTHAMMER_FACTIONS
  const full = (name: string, date: string) => Array.from({ length: 25 }, (_, index) => row(`${name}-${index}`, date))
  const names = { detachmentNames: ['Busy', 'Quiet'], dispositionNames: ['Disruption'] }
  const pages: Record<string, object[]> = {
    ' ': full('newest', '2026-12-19'),
    'Busy ': full('busy', '2026-12-12'),
    'Busy Disruption': [row('deep', '2026-12-01'), row('too-old', '2026-10-01')],
    'Quiet ': [row('quiet', '2026-12-05'), row('unread-and-old', '2026-09-01', { numberOfPlayers: null })],
  }
  const asked: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const { pathname, searchParams } = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    if (pathname !== `/factions/${faction}`) return new Response(factionPage([]))
    const filter = `${searchParams.get('detachment') ?? ''} ${searchParams.get('disposition') ?? ''}`
    asked.push(filter)
    expect(searchParams.get('includeRtt')).toBe('true')
    return new Response(factionPage(pages[filter]!, names))
  })
  const run = (held: Parameters<typeof listhammerLists>[0], now: string) =>
    listhammerLists(held, async () => undefined, { now: new Date(now), catchUp: true })

  const caughtUp = await run({ lists: [], readOn: {}, triedOn: {} }, '2026-12-25')
  expect(asked.splice(0)).toEqual([' ', 'Busy ', 'Busy Disruption', 'Quiet '])
  expect(caughtUp.pages.lists).toHaveLength(52)
  expect(caughtUp.failure).toBeNull()
  // Later that day the newest page is enough, and the older lists stay.
  const next = await run(caughtUp.pages, '2026-12-25T18:00:00Z')
  expect(asked).toEqual([' '])
  expect(next.pages.lists).toHaveLength(52)
})

it('ends the run’s catch-up at a Detachment page that fails, and tries that faction again the next day', async () => {
  const full = Array.from({ length: 25 }, (_, index) => row(`newest-${index}`, '2026-12-19'))
  const names = { detachmentNames: ['Broken', 'Quiet'], dispositionNames: [] }
  const asked: (string | null)[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const { pathname, searchParams } = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const detachment = searchParams.get('detachment')
    const next = pathname === `/factions/${LISTHAMMER_FACTIONS[1]}`
    if (pathname !== `/factions/${LISTHAMMER_FACTIONS[0]}` && !next) return new Response(factionPage([]))
    asked.push(next ? `next ${detachment}` : detachment)
    if (next) return new Response(factionPage(detachment ? [] : full, names))
    if (detachment === 'Broken') return new Response(null, { status: 404 })
    return new Response(factionPage(detachment ? [row('quiet', '2026-12-05')] : full, names))
  })
  const run = (held: Parameters<typeof listhammerLists>[0], now: string) =>
    listhammerLists(held, async () => undefined, { now: new Date(now), catchUp: true })

  const first = await run({ lists: [], readOn: {}, triedOn: {} }, '2026-12-25')
  expect([first.pages.lists.length, first.failure instanceof Error]).toEqual([25, true])
  expect(asked.splice(0)).toEqual([null, 'Broken', 'next null'])
  const later = await run(first.pages, '2026-12-25T18:00:00Z')
  expect(asked.splice(0)).toEqual([null, 'next null', 'next Broken', 'next Quiet'])
  expect(LISTHAMMER_FACTIONS.filter((faction) => !later.pages.readOn[faction])).toEqual([LISTHAMMER_FACTIONS[0]])
  await run(later.pages, '2026-12-26')
  expect(asked.slice(0, 2)).toEqual([null, 'Broken'])
})
