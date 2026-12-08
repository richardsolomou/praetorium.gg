import { expect, it, vi } from 'vitest'
import type { Command } from '../core/battle'
import { log, roster } from '../core/battle.fixtures'
import { battleCard } from './battleCard.fixtures'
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

/** A sealed event's battle as the repository's feed returns it, folded from its log: both lists in, then `play`. */
const card = (token: string, [a, b]: [string, string], ...play: [string, Command][]) =>
  battleCard({
    battle: { id: token, token, createdAt: 0 },
    players: [a, b].map((id, side) => ({ id, name: id, side, automated: false })),
    log: log([a, roster(`${a}’s army`)], [b, roster(`${b}’s army`)], ...play),
  })
const begun = (first: string): [string, Command] => [first, { kind: 'begin-battle', firstPlayerId: first }]
const scores = (player: string, delta: number): [string, Command] => [player, { kind: 'score', category: 'primary', delta }]

async function tablesOf(rounds: number | null) {
  const pairing = (table: number, aId: string, bId: string, battleToken: string | null) => ({
    key: `1-${table}`,
    round: 1,
    table,
    aId,
    bId,
    battleToken,
  })
  const players = ['ada', 'bo', 'cy', 'di', 'ed', 'flo', 'gus', 'hal', 'ivy', 'jo', 'kit', 'lou']
  const repository = {
    sealedEventByToken: vi.fn().mockResolvedValue({
      organizerIds: ['organizer'],
      eventToken: 'event',
      rounds,
      revealedAt: 1,
      scheduleFirst: false,
      teams: null,
      squads: [],
      squadMatches: [],
      pairings: [
        pairing(1, 'ada', 'bo', 'conceded'),
        pairing(2, 'cy', 'di', 'won'),
        pairing(3, 'ed', 'flo', 'playing'),
        pairing(4, 'gus', 'hal', 'setup'),
        pairing(5, 'ivy', 'jo', null),
        // Linked to a battle past the capped read.
        pairing(6, 'kit', 'lou', 'unread'),
      ],
      entries: players.map((userId) => ({ userId, status: 'accepted', submitted: true, dropped: false })),
    }),
    battlesBySealedEvent: vi.fn().mockResolvedValue({
      battles: [
        // The higher score conceded, so the result follows the concession.
        card('conceded', ['ada', 'bo'], begun('ada'), scores('ada', 80), scores('bo', 20), [
          'bo',
          { kind: 'end-battle', reason: 'conceded', concededBy: 'ada' },
        ]),
        card('won', ['cy', 'di'], begun('cy'), scores('cy', 70), scores('di', 45), ['cy', { kind: 'end-battle', reason: 'completed' }]),
        card('playing', ['ed', 'flo'], begun('ed'), scores('ed', 10)),
        card('setup', ['gus', 'hal']),
      ],
      nextCursor: { at: 0, id: 'older' },
    }),
  } as unknown as RepositoryPort
  const service = new PraetoriumService(
    repository,
    () => 0,
    () => 0,
    { notify: vi.fn() },
  )
  return service.sealedEventResultsService.sealedEventResults('tournament', 'event')
}

it('says how each Swiss table stands for the rounds export, beside whether the read was partial', async () => {
  const results = await tablesOf(3)
  expect(results).toMatchObject({ partial: true, teams: null, meetings: [] })
  expect(results).not.toHaveProperty('battles')
  expect(results?.tables).toEqual([
    { round: 1, table: 1, a: 'ada', b: 'bo', status: 'finished', outcome: 'b', vp: [80, 20] },
    { round: 1, table: 2, a: 'cy', b: 'di', status: 'finished', outcome: 'a', vp: [70, 45] },
    { round: 1, table: 3, a: 'ed', b: 'flo', status: 'playing', outcome: null, vp: [0, 0] },
    { round: 1, table: 4, a: 'gus', b: 'hal', status: 'setup', outcome: null, vp: [0, 0] },
    { round: 1, table: 5, a: 'ivy', b: 'jo', status: 'not-started', outcome: null, vp: [0, 0] },
    { round: 1, table: 6, a: 'kit', b: 'lou', status: 'unavailable', outcome: null, vp: [0, 0] },
  ])
})

it('has no tables to export without Swiss rounds', async () => {
  expect(await tablesOf(null)).toMatchObject({ tables: null, swiss: null, partial: true })
})
