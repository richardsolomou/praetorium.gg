import { expect, it, vi } from 'vitest'
import type { Command } from '../core/battle'
import { builtRoster, log } from '../core/battle.fixtures'
import { SEALED_EVENT_RESULTS_BATTLE_LIMIT } from '../core/sealedEventResults'
import { buildSealedEventBattle } from '../shared/sealedEventBattle'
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

/**
 * A built list as an entrant sealed it, saved the way the event stores it: a Character `warlord` named its Warlord, as the
 * sealing command requires, beside `unit`, well within the event's 2,000 points.
 */
const sealed = (name: string, warlord: string, unit: string) => {
  const { roster } = builtRoster(name, [warlord, unit]) as Extract<Command, { kind: 'attach-roster' }>
  const { built } = roster
  if (!built) return JSON.stringify(roster)
  const units = built.units.map((entry, index) =>
    index === 0 ? { ...entry, models: 1, group: 'character' as const, warlord: true } : entry,
  )
  return JSON.stringify({ ...roster, built: { ...built, units } })
}

/**
 * A sealed event's battle as the repository's feed returns it, folded from its log: opened by `a` against `b` as creating
 * the paired table does, both built lists in and sealed for the event, then `play`, its last command at `at`.
 */
const card = (token: string, [a, b]: [string, string], at: number, ...play: [string, Command][]) => {
  const { initialCommands } = buildSealedEventBattle(
    {
      token: 'tournament',
      eventToken: 'event',
      format: '1v1',
      rosterLimit: 2_000,
      soloPoints: null,
      allyPoints: null,
      sharedPoints: false,
      revealedAt: 1,
      rounds: 10,
      paired: true,
      entries: [
        { userId: a, snapshot: sealed(`${a}’s army`, 'Captain', 'Intercessors') },
        { userId: b, snapshot: sealed(`${b}’s army`, 'Lord of Contagion', 'Plague Marines') },
      ].map((entry) => ({ ...entry, requiredLimit: 2_000, teamId: null, teamDisposition: null, teamWarlord: null })),
    },
    a,
    b,
    null,
    token,
  )
  const commands = log(...initialCommands.map((command): [string, Command] => [a, command]), ...play)
  // Created just before its first command, then one command after another up to `at`, from which the feed dates its activity.
  const createdAt = at - commands.length
  return battleCard({
    battle: { id: token, token, createdAt },
    players: [a, b].map((id, side) => ({ id, name: id, side, automated: false })),
    log: commands.map((entry) => ({ ...entry, at: createdAt + entry.at + 1 })),
  })
}
type Card = ReturnType<typeof card>

/**
 * The results of a tournament `sealedEvent` whose battles are `cards`. A list of tournaments is what each read of it returns
 * in turn, the last for every read after.
 */
function resultsOf(sealedEvent: object | readonly object[], cards: readonly Card[]) {
  const reads = Array.isArray(sealedEvent) ? [...sealedEvent] : [sealedEvent]
  return liveResultsOf(
    () => (reads.length > 1 ? reads.shift() : reads[0]),
    () => cards,
  )
}

/**
 * The results of the tournament `sealedEvent()` and its battles `cards()` as they stand at each read, the repository paging
 * its feed with the latest activity first, ties by ID, and a cursor from the last card a capped read returned. The first read
 * of the battles takes its page, then holds until `duringFirstFeedRead` has run.
 */
function liveResultsOf(sealedEvent: () => object | undefined, cards: () => readonly Card[], duringFirstFeedRead = () => {}) {
  const ours = (token: string, eventToken: string | undefined) => token === 'tournament' && eventToken === 'event'
  let feedReads = 0
  const repository = {
    sealedEventByToken: async (token: string, _viewerId: string | null, eventToken?: string) =>
      ours(token, eventToken) ? sealedEvent() : null,
    battlesBySealedEvent: async (token: string, eventToken: string, page: { limit: number }) => {
      if (!ours(token, eventToken)) return { battles: [], nextCursor: null }
      const feed = cards().toSorted((one, other) => other.at - one.at || other.battle.id.localeCompare(one.battle.id))
      const battles = feed.slice(0, page.limit)
      const last = battles.at(-1)
      if (feedReads++ === 0) duringFirstFeedRead()
      return { battles, nextCursor: feed.length > page.limit && last ? { at: last.at, id: last.battle.id } : null }
    },
  } as unknown as RepositoryPort
  const service = new PraetoriumService(
    repository,
    () => 0,
    () => 0,
    { notify: vi.fn() },
  )
  return service.sealedEventResultsService.sealedEventResults('tournament', 'event')
}

const tournament = {
  organizerIds: ['organizer'],
  eventToken: 'event',
  revealedAt: 1,
  scheduleFirst: false,
  teams: null,
  squads: [],
  squadMatches: [],
}
const entrant = (userId: string, name: string) => ({ userId, name, status: 'accepted', submitted: true, dropped: false })
const begun = (first: string): [string, Command] => [first, { kind: 'begin-battle', firstPlayerId: first }]
const scores = (player: string, delta: number): [string, Command] => [player, { kind: 'score', category: 'primary', delta }]

/**
 * A ten-round Swiss tournament of 104 players, 52 tables a round and no rematches, too many battles for one capped read.
 * Every earlier round has finished; the last has a table of each state.
 */
async function tablesOf(rounds: 10 | null) {
  const player = (index: number) => `p${index}`
  const seats = (round: number, table: number): [string, string] => [player(table - 1), player(52 + ((table - 1 + round - 1) % 52))]
  const schedule = Array.from({ length: 10 }, (_, index) => index + 1).flatMap((round) =>
    Array.from({ length: 52 }, (_, index) => ({ round, table: index + 1 })),
  )
  // The last round's table 5 has no battle yet.
  const battleToken = (round: number, table: number) => (round === 10 && table === 5 ? null : `r${round}t${table}`)
  const sealedEvent = {
    ...tournament,
    rounds,
    // Open play pairs no tables.
    pairings:
      rounds === null
        ? []
        : schedule.map(({ round, table }) => {
            const [aId, bId] = seats(round, table)
            return { key: `${round}-${table}`, round, table, aId, bId, battleToken: battleToken(round, table) }
          }),
    entries: Array.from({ length: 104 }, (_, index) => entrant(player(index), `Player ${index}`)),
  }
  const reported = (a: string, b: string): [string, Command] => [a, { kind: 'report-result', vp: { [a]: 60, [b]: 40 } }]
  const battle = (round: number, table: number) => {
    const [a, b] = seats(round, table)
    const token = battleToken(round, table)
    if (token === null) return []
    // Each round's tables last played after the round before's, so the first round's first tables are the oldest.
    const at = 1_000 * round + table
    if (round < 10 || table > 5) return [card(token, [a, b], at, begun(a), reported(a, b))]
    // The higher score conceded, so the result follows the concession.
    if (table === 1)
      return [
        card(token, [a, b], at, begun(a), scores(a, 80), scores(b, 20), [b, { kind: 'end-battle', reason: 'conceded', concededBy: a }]),
      ]
    if (table === 2) return [card(token, [a, b], at, begun(a), [a, { kind: 'report-result', vp: { [a]: 70, [b]: 45 } }])]
    if (table === 3) return [card(token, [a, b], at, begun(a), scores(a, 10))]
    return [card(token, [a, b], at)]
  }
  return resultsOf(
    sealedEvent,
    schedule.flatMap(({ round, table }) => battle(round, table)),
  )
}

it('says how each Swiss table stands for the rounds export, beside whether the read was partial', async () => {
  const results = await tablesOf(10)
  expect(results).toMatchObject({ partial: true, teams: null, meetings: [], teamByes: null })
  expect(results).not.toHaveProperty('battles')
  expect(results?.entrants?.[0]).toEqual({ userId: 'p0', name: 'Player 0', dropped: false, team: null })
  expect(results?.tables).toHaveLength(520)
  expect(results?.tables?.filter((table) => table.round === 10 && table.table <= 5)).toEqual([
    // Both armies arrive painted, so each side's 10-point bonus counts on top of its primary; a reported score takes none.
    { round: 10, table: 1, a: 'p0', b: 'p61', status: 'finished', outcome: 'b', vp: [90, 30] },
    { round: 10, table: 2, a: 'p1', b: 'p62', status: 'finished', outcome: 'a', vp: [70, 45] },
    { round: 10, table: 3, a: 'p2', b: 'p63', status: 'playing', outcome: null, vp: [0, 0] },
    { round: 10, table: 4, a: 'p3', b: 'p64', status: 'setup', outcome: null, vp: [0, 0] },
    { round: 10, table: 5, a: 'p4', b: 'p65', status: 'not-started', outcome: null, vp: [0, 0] },
  ])
  // 519 battles against the cap: the oldest, the first round's first tables, are past the read.
  const past = 519 - SEALED_EVENT_RESULTS_BATTLE_LIMIT
  const unread = results?.tables?.filter((table) => table.status === 'unavailable').map(({ round, table }) => `${round}-${table}`)
  expect(unread).toEqual(Array.from({ length: past }, (_, index) => `1-${index + 1}`))
  expect(results?.tables?.find((table) => table.round === 1 && table.table === past + 1)).toMatchObject({
    status: 'finished',
    outcome: 'a',
  })
})

it('has no tables to export without Swiss rounds', async () => {
  expect(await tablesOf(null)).toMatchObject({ tables: null, entrants: null, teamByes: null, swiss: null, partial: true })
})

it('has a table whose battle was deleted since it was paired not started, when the read held every battle', async () => {
  const results = await resultsOf(
    {
      ...tournament,
      rounds: 3,
      pairings: [{ key: '1-1', round: 1, table: 1, aId: 'ada', bId: 'bo', battleToken: 'deleted' }],
      entries: [entrant('ada', 'Ada'), entrant('bo', 'Bo')],
    },
    [],
  )
  expect(results).toMatchObject({ partial: false })
  expect(results?.tables).toEqual([{ round: 1, table: 1, a: 'ada', b: 'bo', status: 'not-started', outcome: null, vp: [0, 0] }])
})

/** Round one: Ada against Bo, their battle `battleToken`, and Cy against Di in `b-2`, with `dropped` withdrawn. */
const withdrawal = (battleToken: string | null, dropped: readonly string[]) => ({
  ...tournament,
  rounds: 3,
  pairings: [
    { key: '1-1', round: 1, table: 1, aId: 'ada', bId: 'bo', battleToken },
    { key: '1-2', round: 1, table: 2, aId: 'cy', bId: 'di', battleToken: 'b-2' },
  ],
  entries: [entrant('ada', 'Ada'), entrant('bo', 'Bo'), entrant('cy', 'Cy'), entrant('di', 'Di')].map((entry) => ({
    ...entry,
    dropped: dropped.includes(entry.userId),
  })),
})
// Ada's battle, which her withdrawal unlinked from the table, finished afterwards with Bo conceding it.
const unlinked = card('b-1', ['ada', 'bo'], 100, begun('ada'), ['bo', { kind: 'end-battle', reason: 'conceded', concededBy: 'bo' }])

it('reads a withdrawal that lands while the battles are read before scoring the table, then reads the battles again', async () => {
  let db = {
    event: withdrawal('b-1', []),
    cards: [card('b-1', ['ada', 'bo'], 90, begun('ada')), card('b-2', ['cy', 'di'], 95, begun('cy'))],
  }
  const results = await liveResultsOf(
    () => db.event,
    () => db.cards,
    () => {
      // While the first read of the battles is out, Ada withdraws, Bo concedes the battle that unlinked, and Cy reports
      // table 2's score: only a fresh read of the battles holds that score.
      db = {
        event: withdrawal(null, ['ada']),
        cards: [unlinked, card('b-2', ['cy', 'di'], 110, begun('cy'), ['cy', { kind: 'report-result', vp: { cy: 70, di: 45 } }])],
      }
    },
  )
  expect(results?.tables).toEqual([
    { round: 1, table: 1, a: 'ada', b: 'bo', status: 'not-started', outcome: null, vp: [0, 0] },
    { round: 1, table: 2, a: 'cy', b: 'di', status: 'finished', outcome: 'a', vp: [70, 45] },
  ])
  expect(results?.entrants).toEqual([
    { userId: 'ada', name: 'Ada', dropped: true, team: null },
    { userId: 'bo', name: 'Bo', dropped: false, team: null },
    { userId: 'cy', name: 'Cy', dropped: false, team: null },
    { userId: 'di', name: 'Di', dropped: false, team: null },
  ])
})

it('has no tables to export while the pairings keep changing around every read of the battles', async () => {
  const results = await resultsOf([withdrawal('b-1', []), withdrawal(null, ['ada']), withdrawal(null, ['ada', 'bo'])], [unlinked])
  expect(results).toMatchObject({ tables: null, entrants: null, teamByes: null })
})
