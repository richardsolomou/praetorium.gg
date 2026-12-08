import { describe, expect, it } from 'vitest'
import { reduceBattle, type Roster } from './battle'
import { BCP_40K, type BcpEvent, bcpTable, bcpTableCommands, parseBcpProfileUrl } from './bcpBattle'

describe('a Best Coast Pairings profile link', () => {
  it.each([
    'https://www.bestcoastpairings.com/user/aBc123_-x',
    'https://bestcoastpairings.com/user/aBc123_-x',
    'https://www.bestcoastpairings.com/user/aBc123_-x/',
    'https://www.bestcoastpairings.com/user/aBc123_-x?tab=events#top',
    '  https://www.bestcoastpairings.com/user/aBc123_-x  ',
  ])('names the user in %s', (link) => {
    expect(parseBcpProfileUrl(link)).toBe('aBc123_-x')
  })

  it.each([
    'aBc123',
    'http://www.bestcoastpairings.com/user/aBc123',
    'https://bestcoastpairings.com.evil.test/user/aBc123',
    'https://www.bestcoastpairings.com/event/aBc123',
    'https://www.bestcoastpairings.com/user/aBc123/events',
    'https://www.bestcoastpairings.com/user/a%2Fb',
    `https://www.bestcoastpairings.com/user/${'a'.repeat(65)}`,
  ])('refuses %s', (link) => {
    expect(parseBcpProfileUrl(link)).toBeNull()
  })
})

const ME = 'bcp-me'
const THEM = 'bcp-them'
const seats = { userId: 'me', guestId: 'guest:battle:0' }
const own: Roster = {
  name: 'Space Marines',
  text: 'Space Marines',
  built: { catalogueId: 'sm', revision: 'rev', limit: 2000, detachment: null, detachments: [], disposition: null, units: [] },
}
const opponent: Roster = { name: 'Mystery Legion', text: 'Mystery Legion' }

const event = (patch: Partial<BcpEvent> = {}): BcpEvent => ({
  id: 'event1',
  eventDate: '2026-04-11T09:00:00.000Z',
  pointsValue: 2000,
  numberOfRounds: 5,
  gameSystemId: BCP_40K,
  doublesEvent: false,
  teamEvent: false,
  ...patch,
})

type Table = Record<string, unknown> & { first?: string; second?: string; mine?: number; theirs?: number }

/** A table as BCP answers it, with fields an import never reads, such as each seat's registration id, left off. */
const pairing = ({ first = ME, second = THEM, mine = 72, theirs = 60, ...patch }: Table = {}) => ({
  id: 'pairing1',
  isDone: true,
  updated_at: '2026-04-11T15:30:00.000Z',
  player1: { faction: first === ME ? 'Space Marines' : 'Mystery Legion', user: { id: first } },
  player2: { faction: first === ME ? 'Mystery Legion' : 'Space Marines', user: { id: second } },
  player1Game: { points: first === ME ? mine : theirs },
  player2Game: { points: first === ME ? theirs : mine },
  ...patch,
})

function table(raw: unknown = pairing(), at: BcpEvent = event()) {
  const found = bcpTable(at, raw, ME)
  if (typeof found === 'string') throw new Error(found)
  return found
}

function folded(raw?: unknown, at?: BcpEvent) {
  const commands = bcpTableCommands(table(raw, at), seats, { own, opponent })
  if (typeof commands === 'string') throw new Error(commands)
  return reduceBattle(
    [seats.userId, seats.guestId],
    commands.map((command, index) => ({ seq: index + 1, by: seats.userId, at: 0, command })),
    [0, 1],
  )
}

describe('a finished Best Coast Pairings table', () => {
  it.each([
    ['the first player', pairing()],
    ['the second player', pairing({ first: THEM, second: ME })],
  ])('reports both final scores on this app’s seats when the importer was %s', (_case, raw) => {
    const state = folded(raw)
    expect([state.status, state.result?.reason, state.settings.manual]).toEqual(['finished', 'reported', true])
    expect(state.players.map((player) => [player.id, player.primary, player.roster?.name])).toEqual([
      ['me', 72, 'Space Marines'],
      ['guest:battle:0', 60, 'Mystery Legion'],
    ])
  })

  it.each([
    ['the first player', pairing()],
    ['the second player', pairing({ first: THEM, second: ME })],
  ])('names each side’s faction and the opponent from the importer’s side when the importer was %s', (_case, raw) => {
    expect(table(raw)).toMatchObject({
      sourceId: 'pairing1',
      opponentId: THEM,
      ownFaction: 'Space Marines',
      opponentFaction: 'Mystery Legion',
    })
  })

  it.each([
    [
      'when it was paired, over a score corrected later',
      { created_at: '2026-04-11T13:00:00.000Z', updated_at: '2026-04-20T10:00:00.000Z' },
      '2026-04-11T13:00:00.000Z',
    ],
    ['when its result was last entered without a pairing date', {}, '2026-04-11T15:30:00.000Z'],
    ['on the event’s day without either', { updated_at: null }, '2026-04-11T09:00:00.000Z'],
    // A date before 1970 cannot be stored, so the next one along stands in for it.
    ['past a pairing date before 1970', { created_at: '1969-12-31T23:59:59.000Z' }, '2026-04-11T15:30:00.000Z'],
    // A date BCP records as anything but text falls back as well, rather than leaving the table out.
    ['past a pairing date BCP records as a number', { created_at: 1712840400000 }, '2026-04-11T15:30:00.000Z'],
    ['on the event’s day past a result date BCP records as an object', { updated_at: {} }, '2026-04-11T09:00:00.000Z'],
    // `Date.parse` reads these as 1 January 2000 and 3 March, so only an ISO date on the calendar counts.
    ['past a pairing date that is not an ISO date', { created_at: '0' }, '2026-04-11T15:30:00.000Z'],
    [
      'on the event’s day past dates not on the calendar',
      { created_at: '2026-02-31', updated_at: '2026-02-30T10:00:00Z' },
      '2026-04-11T09:00:00.000Z',
    ],
  ])('is dated %s', (_case, patch, date) => {
    expect(table(pairing(patch)).createdAt).toBe(Date.parse(date))
  })

  it('keeps a draw', () => {
    expect(folded(pairing({ mine: 55, theirs: 55 })).players.map((player) => player.primary)).toEqual([55, 55])
  })

  it.each([
    ['a supported size', 2000, 2000],
    ['no points value', 0, null],
    ['a size this app does not play', 1750, null],
  ])('plays at the event’s points only for %s', (_case, pointsValue, limit) => {
    expect(folded(pairing(), event({ pointsValue })).settings.limit).toBe(limit)
  })
})

describe('a Best Coast Pairings table that stays out', () => {
  it.each([
    ['another game system', pairing(), event({ gameSystemId: 'other' }), 'skipped'],
    ['a doubles event', pairing(), event({ doublesEvent: true }), 'skipped'],
    ['a team event', pairing(), event({ teamEvent: true }), 'skipped'],
    ['an event with no rounds', pairing(), event({ numberOfRounds: 0 }), 'skipped'],
    ['an unfinished table', pairing({ isDone: false }), event(), 'unfinished'],
    ['another table in the same round', pairing({ first: 'someone', second: 'else' }), event(), 'not-a-player'],
    ['a bye', pairing({ player2: null, player2Game: null }), event(), 'skipped'],
    ['the importer on both sides', pairing({ second: ME }), event(), 'skipped'],
    ['a score past what can be reported', pairing({ mine: 1000 }), event(), 'skipped'],
    ['a fractional score', pairing({ theirs: 12.5 }), event(), 'skipped'],
    ['a missing score', pairing({ player2Game: { points: null } }), event(), 'skipped'],
    ['no date at all', pairing({ updated_at: null }), event({ eventDate: 'soon' }), 'skipped'],
    ['only dates before 1970', pairing({ updated_at: '1960-01-01T00:00:00.000Z' }), event({ eventDate: '1960-01-01' }), 'skipped'],
    ['a table BCP answers oddly', { id: 'pairing1', player1: 'nobody' }, event(), 'skipped'],
  ] as const)('leaves out %s', (_case, raw, at, outcome) => {
    expect(bcpTable(at, raw, ME)).toBe(outcome)
  })
})
