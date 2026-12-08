import { expect, it, vi } from 'vitest'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'

async function pairRound(result: string) {
  const notify = vi.fn()
  const repository = { pairSealedEventRound: vi.fn().mockResolvedValue(result) } as unknown as RepositoryPort
  const service = new PraetoriumService(
    repository,
    () => 0,
    () => 0,
    { notify },
  )
  vi.spyOn(service.sealedEventService, 'sealedEvent').mockResolvedValue({
    eventToken: 'event',
    rounds: 3,
    revealedAt: 1,
    pairings: [],
    entries: ['organizer', 'bob', 'carol'].map((userId) => ({ userId, status: 'accepted', submitted: true })),
  } as never)
  vi.spyOn(service.sealedEventResultsService, 'sealedEventBattles').mockResolvedValue({ battles: [], nextCursor: null })
  await service.sealedEventResultsService.pairSealedEventRound('tournament', 'event', 'organizer').catch(() => {})
  return notify
}

it('tells every seated player, the bye included, that the round is paired', async () => {
  expect((await pairRound('paired')).mock.calls[0]?.[0]).toEqual([
    {
      kind: 'sealed-event-round-paired',
      actorId: 'organizer',
      recipientIds: ['organizer', 'bob', 'carol'],
      sealedEventToken: 'tournament',
      eventToken: 'event',
      round: 1,
    },
  ])
})

it.each(['not-ready', 'stale'])('tells nobody when pairing is %s', async (result) => {
  expect((await pairRound(result)).mock.calls).toEqual([])
})

async function tablesOf(rounds: number | null) {
  const service = new PraetoriumService(
    {} as RepositoryPort,
    () => 0,
    () => 0,
    { notify: vi.fn() },
  )
  const battle = (token: string, playerIds: [string, string], status: string, scores = [0, 0], concededBy: string | null = null) => ({
    token,
    status,
    playerIds,
    players: playerIds,
    sides: [0, 1],
    scores,
    factions: [null, null],
    result: status === 'finished' ? { concededBy } : null,
    lastActivity: 1,
  })
  const pairing = (table: number, aId: string, bId: string, battleToken: string | null) => ({
    key: `1-${table}`,
    round: 1,
    table,
    aId,
    bId,
    battleToken,
  })
  const players = ['ada', 'bo', 'cy', 'di', 'ed', 'flo', 'gus', 'hal', 'ivy', 'jo']
  vi.spyOn(service.sealedEventService, 'sealedEvent').mockResolvedValue({
    eventToken: 'event',
    rounds,
    revealedAt: 1,
    organizer: false,
    scheduleFirst: false,
    teams: null,
    squads: [],
    squadMatches: [],
    pairings: [
      pairing(1, 'ada', 'bo', 'conceded'),
      pairing(2, 'cy', 'di', 'playing'),
      pairing(3, 'ed', 'flo', 'setup'),
      pairing(4, 'gus', 'hal', null),
      // Linked to a battle past the capped read.
      pairing(5, 'ivy', 'jo', 'unread'),
    ],
    entries: players.map((userId) => ({ userId, status: 'accepted', submitted: true, dropped: false })),
  } as never)
  vi.spyOn(service.sealedEventResultsService, 'sealedEventBattles').mockResolvedValue({
    battles: [
      // The higher score conceded, so the result follows the concession.
      battle('conceded', ['ada', 'bo'], 'finished', [80, 20], 'ada'),
      battle('playing', ['cy', 'di'], 'playing'),
      battle('setup', ['ed', 'flo'], 'setup'),
    ],
    nextCursor: 'more',
  } as never)
  return service.sealedEventResultsService.sealedEventResults('tournament', 'event')
}

it('says how each Swiss table stands for the rounds export, beside whether the read was partial', async () => {
  const results = await tablesOf(3)
  expect(results?.partial).toBe(true)
  expect(results?.tables?.map(({ table, a, b, status, outcome, vp }) => ({ table, a, b, status, outcome, vp }))).toEqual([
    { table: 1, a: 'ada', b: 'bo', status: 'finished', outcome: 'b', vp: [80, 20] },
    { table: 2, a: 'cy', b: 'di', status: 'playing', outcome: null, vp: [0, 0] },
    { table: 3, a: 'ed', b: 'flo', status: 'setup', outcome: null, vp: [0, 0] },
    { table: 4, a: 'gus', b: 'hal', status: 'not-started', outcome: null, vp: [0, 0] },
    { table: 5, a: 'ivy', b: 'jo', status: 'unavailable', outcome: null, vp: [0, 0] },
  ])
})

it('has no tables to export without Swiss rounds', async () => {
  expect((await tablesOf(null))?.tables).toBeNull()
})
