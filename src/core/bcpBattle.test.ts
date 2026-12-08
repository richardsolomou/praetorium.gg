import { describe, expect, it } from 'vitest'
import { reduceBattle, type Roster } from './battle'
import { BCP_40K, type BcpEvent, type BcpPairing, bcpPairingImport, parseBcpProfileUrl } from './bcpBattle'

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
const seats = { bcpUserId: ME, userId: 'me', guestId: 'guest:battle:0' }
const own: Roster = {
  name: 'Space Marines',
  text: 'Space Marines',
  built: { catalogueId: 'sm', revision: 'rev', limit: 2000, detachment: null, detachments: [], disposition: null, units: [] },
}
const opponent: Roster = { name: 'Mystery Legion', text: 'Mystery Legion' }

const event = (patch: Partial<BcpEvent> = {}): BcpEvent => ({
  id: 'event1',
  name: 'Spring GT',
  eventDate: '2026-04-11T09:00:00.000Z',
  pointsValue: 2000,
  numberOfRounds: 5,
  gameSystemId: BCP_40K,
  doublesEvent: false,
  teamEvent: false,
  ...patch,
})

type Table = Partial<BcpPairing> & { first?: string; second?: string; mine?: number; theirs?: number }

const pairing = ({ first = ME, second = THEM, mine = 72, theirs = 60, ...patch }: Table = {}): BcpPairing => ({
  id: 'pairing1',
  round: 2,
  isDone: true,
  updated_at: '2026-04-11T15:30:00.000Z',
  player1: { id: 'p1', faction: 'Space Marines', user: { id: first } },
  player2: { id: 'p2', faction: 'Mystery Legion', user: { id: second } },
  player1Game: { points: first === ME ? mine : theirs },
  player2Game: { points: first === ME ? theirs : mine },
  ...patch,
})

function imported(table: BcpPairing = pairing(), at: BcpEvent = event()) {
  const copy = bcpPairingImport(at, table, seats, { own, opponent })
  if (typeof copy === 'string') throw new Error(copy)
  return copy
}

const folded = (table?: BcpPairing, at?: BcpEvent) =>
  reduceBattle(
    [seats.userId, seats.guestId],
    imported(table, at).commands.map((command, index) => ({ seq: index + 1, by: seats.userId, at: 0, command })),
    [0, 1],
  )

describe('a finished Best Coast Pairings table', () => {
  it.each([
    ['the first player', pairing()],
    ['the second player', pairing({ first: THEM, second: ME })],
  ])('reports both final scores on this app’s seats when the importer was %s', (_case, table) => {
    const state = folded(table)
    expect([state.status, state.result?.reason, state.settings.manual]).toEqual(['finished', 'reported', true])
    expect(state.players.map((player) => [player.id, player.primary, player.roster?.name])).toEqual([
      ['me', 72, 'Space Marines'],
      ['guest:battle:0', 60, 'Mystery Legion'],
    ])
  })

  it('stands the opponent in as a guest under a fixed name, never their BCP name', () => {
    expect(imported()).toMatchObject({ sourceId: 'pairing1', opponentId: THEM, guestName: 'BCP opponent' })
  })

  it('is dated when its result was last entered, or on the event’s day without one', () => {
    expect(imported().createdAt).toBe(Date.parse('2026-04-11T15:30:00.000Z'))
    expect(imported(pairing({ updated_at: null })).createdAt).toBe(Date.parse('2026-04-11T09:00:00.000Z'))
  })

  it('keeps a draw', () => {
    expect(folded(pairing({ mine: 55, theirs: 55 })).players.map((player) => player.primary)).toEqual([55, 55])
  })

  it.each([
    ['a supported size', 2000, 2000],
    ['no points value', 0, null],
    ['a size this app does not play', 1750, null],
  ])('plays at the event’s points only for %s', (_case, pointsValue, limit) => {
    const configure = imported(pairing(), event({ pointsValue })).commands[0]
    expect(configure).toMatchObject({ kind: 'configure-battle', limit, manual: true })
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
  ] as const)('leaves out %s', (_case, table, at, outcome) => {
    expect(bcpPairingImport(at, table, seats, { own, opponent })).toBe(outcome)
  })
})
