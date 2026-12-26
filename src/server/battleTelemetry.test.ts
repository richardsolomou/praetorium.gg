import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gunzipSync } from 'node:zlib'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hostVariable, projectTokenVariable } from '../contracts/posthog'
import { type Command, commandRefusal, reduceBattle } from '../core/battle'
import { ALICE, BOB, log, NAMES, PLAYERS, started as beganLog } from '../core/battle.fixtures'
import { type BattleView, battleView } from '../core/battleView'
import { captureBattleCommand } from './battleTelemetry'
import { submitBattleCommand } from './battleSubmission'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'
import { createTelemetry } from './telemetry'

type CaptureMessage = { distinctId: string; event: string; properties?: object }

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
  // The capture spy, or for one test the real SDK.
  telemetry: null as unknown,
  // The battle service a submission reaches, for the test that submits through it.
  battles: null as unknown as { submit: (...args: unknown[]) => Promise<unknown> },
  // Bases with one variant each, a list standing alone, and a variant whose base was deleted, leaving it alone in its group.
  rosters: new Map([
    ['base', { id: 'base', userId: 'player', baseRosterId: null }],
    ['their-base', { id: 'their-base', userId: 'opponent', baseRosterId: null }],
    ['alone', { id: 'alone', userId: 'player', baseRosterId: null }],
    ['orphan', { id: 'orphan', userId: 'opponent', baseRosterId: 'deleted-base' }],
  ]),
  groups: new Map([
    ['player/base', ['base', 'base-variant']],
    ['opponent/their-base', ['their-base', 'their-variant']],
    ['player/alone', ['alone']],
    ['opponent/deleted-base', ['orphan']],
  ]),
}))
vi.mock('./app', () => ({
  app: () => ({
    repository: {
      roster: async (id: string) => {
        if (id === 'unreadable') throw new Error('read failed')
        return mocks.rosters.get(id)
      },
    },
    rulesFor: async () => null,
    service: {
      submit: (...args: unknown[]) => mocks.battles.submit(...args),
      rosterService: {
        // Like the real read, a group comes back only from its owner's library.
        rosterGroup: async (userId: string, roster: { id: string; baseRosterId: string | null }) =>
          (mocks.groups.get(`${userId}/${roster.baseRosterId ?? roster.id}`) ?? []).map((id) => ({ id })),
      },
    },
    telemetry: mocks.telemetry,
  }),
}))

const appended = { result: { outcome: 'appended', seq: 1 } } as const
const captured = (name: string) => mocks.capture.mock.calls.filter(([, event]) => event === name).map(([, , properties]) => properties)
const submitted = () => captured('battle_command_submitted')[0]
const finishes = () => captured('battle_finished')

beforeEach(() => {
  mocks.capture.mockReset()
  mocks.telemetry = {
    posthog: { capture: (message: CaptureMessage) => mocks.capture(message.distinctId, message.event, message.properties) },
  }
})

/** A PostHog host on loopback that keeps every event the real SDK sends it. */
async function loopbackSink() {
  const received: { path: string; batch?: { event: string; properties: Record<string, unknown> }[] }[] = []
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const raw = Buffer.concat(chunks)
      const body = JSON.parse((request.headers['content-encoding'] === 'gzip' ? gunzipSync(raw) : raw).toString() || '{}')
      received.push({ path: request.url!.split('?')[0]!, ...body })
      // posthog-node treats a batch that is not answered event by event as failed.
      const results = Object.fromEntries((body.batch ?? []).map(({ uuid }: { uuid: string }) => [uuid, { result: 'ok' }]))
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body.batch ? { results } : {}))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const telemetry = createTelemetry({ [projectTokenVariable]: 'phc_test', [hostVariable]: host, NODE_ENV: 'production' })
  return {
    telemetry,
    /** Flushes the SDK, closes the host, and answers the events it received by name. */
    async close(name: string) {
      await telemetry.shutdown()
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
      return received
        .filter(({ path }) => path === '/i/v1/analytics/events')
        .flatMap((body) => body.batch ?? [])
        .filter(({ event }) => event === name)
        .map(({ properties }) => properties)
    },
  }
}

it('reports a CP claimed from an ability, and no other CP gain', async () => {
  const strategist = {
    ability: 'Grand Strategist',
    timing: { moment: 'phase-start' as const, phase: 'command' as const, turn: 'your-turn' as const },
  }
  const fielded: Command = {
    kind: 'attach-roster',
    roster: {
      name: 'Necrons',
      text: 'Imotekh',
      built: {
        catalogueId: 'cat',
        revision: 'rev',
        limit: 2000,
        detachment: null,
        disposition: null,
        units: [{ key: 'u0', name: 'Imotekh', points: 100, models: 1, cpGains: [strategist] }],
      },
    },
  }
  const players = NAMES.map((player, side) => ({ ...player, side, automated: false }))
  // Alice's Command phase has begun, so Grand Strategist is due.
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players,
    log: log(
      [ALICE, fielded],
      [BOB, { kind: 'attach-roster', roster: { name: 'Marines', text: 'Marines' } }],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    ),
  }
  // Like the repository, the append answers stale past the sequence it was asked at, folds the stored log, refuses what
  // the battle refuses and appends the rest.
  const repository = {
    battleHistoryByToken: async () => ({ ...history, log: [...history.log] }),
    battleByToken: async () => ({ ...history, log: [...history.log] }),
    submit: async ({ userId, expectedSeq, command }: { userId: string; expectedSeq: number; command: Command }) => {
      const state = reduceBattle(PLAYERS, history.log, [0, 1])
      if (expectedSeq !== state.seq) return { result: { outcome: 'stale', seq: state.seq }, log: history.log }
      const refusal = commandRefusal(state, userId, command)
      if (refusal) return { result: { outcome: 'refused', code: refusal.code, reason: refusal.message }, log: history.log }
      history.log = [...history.log, { seq: state.seq + 1, by: userId, at: 0, command }]
      return { result: { outcome: 'appended', seq: state.seq + 1 }, log: history.log }
    },
  }
  mocks.battles = new PraetoriumService(
    repository as unknown as RepositoryPort,
    () => 10,
    () => 0,
  ) as never
  const sink = await loopbackSink()
  mocks.telemetry = sink.telemetry
  let events: Record<string, unknown>[]
  try {
    // The claim, the same claim once the round's extra CP is spent, and the opponent's plain +1 CP.
    for (const [by, command] of [
      [ALICE, { kind: 'adjust-cp', delta: 1, ability: 'Grand Strategist' }],
      [ALICE, { kind: 'adjust-cp', delta: 1, ability: 'Grand Strategist' }],
      [BOB, { kind: 'adjust-cp', delta: 1 }],
    ] satisfies [string, Command][])
      await submitBattleCommand(by, { token: 'token', expectedSeq: history.log.length, command })
  } finally {
    events = await sink.close('battle_command_submitted')
  }

  expect(events.map((event) => [event.command, event.outcome, event.ability_cp ?? 'none'])).toEqual([
    ['adjust-cp', 'appended', 1],
    ['adjust-cp', 'refused', 'none'],
    ['adjust-cp', 'appended', 'none'],
  ])
})

it('reports the formation a unit was set to', async () => {
  await captureBattleCommand(
    'player',
    'battle-id',
    { kind: 'set-unit-formation', unitKey: 'u0', formation: 'deep-strike' },
    appended,
    1,
    'direct',
  )

  expect(submitted()).toMatchObject({ formation: 'deep-strike' })
})

it.each([90, null])('reports the chess clock limit a battle is set up with: %s', async (clockLimitMinutes) => {
  const command: Command = {
    kind: 'configure-battle',
    limit: 2000,
    missionPackId: null,
    terrainLayoutId: null,
    twistId: null,
    clockLimitMinutes,
  }

  await captureBattleCommand('player', 'battle-id', command, appended, 1, 'direct')

  expect(submitted()).toMatchObject({ clock_limit_minutes: clockLimitMinutes })
})

describe('the chess clock a battle holds', () => {
  const configure = (clockLimitMinutes: number | null): Command => ({
    kind: 'configure-battle',
    limit: 2000,
    missionPackId: null,
    terrainLayoutId: null,
    twistId: null,
    clockLimitMinutes,
  })
  const startedView = (...setup: [string, Command][]) =>
    battleView({ token: 'abc' }, NAMES, reduceBattle(PLAYERS, log(...setup, ...beganLog())), ALICE)
  const start = (view: BattleView) =>
    captureBattleCommand(ALICE, 'battle-id', { kind: 'begin-battle', firstPlayerId: ALICE }, { ...appended, screen: { view } }, 1, 'direct')

  it.each([
    ['a player set', [[ALICE, configure(60)]], { clock_limit_minutes: 60, clock_fixed: false }],
    ['an organizer fixed', [['organizer', { kind: 'fix-clock', minutes: 90 }]], { clock_limit_minutes: 90, clock_fixed: true }],
  ] satisfies [string, [string, Command][], object][])('reports a limit %s', async (_, setup, clock) => {
    await start(startedView(...setup))

    expect(captured('battle_started')[0]).toMatchObject(clock)
  })

  it('reports it on a draft filling and on a finish too', async () => {
    const view = startedView(['organizer', { kind: 'fix-clock', minutes: 90 }])
    const lastArmy: Command = { kind: 'attach-roster', roster: { name: 'Death Guard', text: '10 Plague Marines' } }

    await captureBattleCommand(ALICE, 'battle-id', lastArmy, { ...appended, filled: true, screen: { view } }, 1, 'direct')
    await captureBattleCommand(
      ALICE,
      'battle-id',
      { kind: 'end-battle' },
      { ...appended, finished: 'completed', screen: { view } },
      1,
      'direct',
    )

    for (const name of ['battle_created', 'battle_finished'])
      expect(captured(name)[0]).toMatchObject({ clock_limit_minutes: 90, clock_fixed: true })
  })

  // Through the real SDK, so an untimed battle reaches PostHog as an explicit null and false, not as a missing property
  // that reads as unknown.
  it('sends an untimed battle as no limit, not as unknown', async () => {
    const sink = await loopbackSink()
    mocks.telemetry = sink.telemetry
    let started: Record<string, unknown>[]
    try {
      await start(startedView())
    } finally {
      started = await sink.close('battle_started')
    }

    expect(started[0]).toMatchObject({ clock_limit_minutes: null, clock_fixed: false })
  })
})

it('marks an action recorded against an earlier phase', async () => {
  const missed = { round: 1, turn: 'player', phase: 'command' } as const
  await captureBattleCommand('player', 'battle-id', { kind: 'adjust-cp', playerId: 'player', delta: 1, missed }, appended, 1, 'direct')

  expect(submitted()).toMatchObject({ missed: true })
})

it('counts the units an attached list starts embarked, without naming them', async () => {
  const embarked = { formation: 'embarked', transportKey: 'u2' }
  const reserved = { formation: 'deep-strike' }
  const units = [
    { key: 'u0', plannedStart: embarked },
    { key: 'u1', plannedStart: embarked },
    { key: 'u2', plannedStart: reserved },
  ]
  const command = { kind: 'attach-roster', roster: { built: { units } } } as unknown as Command

  await captureBattleCommand('player', 'battle-id', command, appended, 1, 'sync')

  expect(submitted()).toMatchObject({ listed_embark_count: 2 })
})

it('counts the units a starting plan places, without naming them or where they go', async () => {
  const placements = [
    { unitKey: 'u0', formation: 'embarked' as const, transportKey: 'u2' },
    { unitKey: 'u1', formation: 'deep-strike' as const },
  ]
  await captureBattleCommand('player', 'battle-id', { kind: 'use-starting-plan', placements }, appended, 1, 'direct')

  expect(submitted()).toMatchObject({ placed_count: 2 })
  expect(JSON.stringify(submitted())).not.toMatch(/u0|u1|deep-strike/)
})

it('identifies the battle a command was submitted to', async () => {
  await captureBattleCommand('player', 'battle-id', { kind: 'reset-setup' }, appended, 1, 'direct')

  expect(submitted()).toMatchObject({ battle_id: 'battle-id' })
})

it('identifies the battle a lifecycle change belongs to', async () => {
  await captureBattleCommand('player', 'battle-id', { kind: 'begin-battle', firstPlayerId: 'player' }, appended, 1, 'direct')

  expect(mocks.capture).toHaveBeenLastCalledWith('player', 'battle_started', { battle_id: 'battle-id', delivery: 'direct' })
})

it('says what kind of game a battle was when it finishes', async () => {
  const view = {
    settings: { playerCount: 2, limit: 2000, manual: false },
    players: [
      { id: 'player', automated: false },
      { id: 'practice', automated: true },
    ],
    sealedEventToken: null,
    round: 5,
  } as unknown as BattleView

  await captureBattleCommand(
    'player',
    'battle-id',
    { kind: 'end-battle' },
    { ...appended, finished: 'completed', screen: { view } },
    1,
    'direct',
  )

  expect(finishes()[0]).toMatchObject({ player_count: 2, automated_seats: 1, guest_seats: 0, sealed_event: false, round: 5 })
})

it.each(['advance', 'settle-opponent-turn', 'end-battle'] as const)('reports a battle that %s finished once, with why', async (kind) => {
  await captureBattleCommand('player', 'battle-id', { kind }, { ...appended, finished: 'completed' }, 1, 'direct')

  expect(finishes()).toEqual([{ battle_id: 'battle-id', reason: 'completed', delivery: 'direct' }])
})

it('reports no finish for an ending command the battle did not finish on', async () => {
  await captureBattleCommand('player', 'battle-id', { kind: 'end-battle', reason: 'conceded', concededBy: 'player' }, appended, 1, 'sync')

  expect(finishes()).toEqual([])
})

it('counts the armies a battle begins with by the saved lists they were fielded from, without naming a list', async () => {
  // The opponent's base with variants, an orphaned variant, a list since deleted, and a pasted list naming a saved id.
  const rosters = [
    { name: 'List', text: '', id: 'their-base', built: {} },
    { name: 'List', text: '', id: 'orphan', built: {} },
    { name: 'List', text: '', id: 'deleted', built: {} },
    { name: 'List', text: '', id: 'alone' },
  ]
  const view = {
    settings: { playerCount: 4, limit: 2000, manual: false },
    players: rosters.map((roster, at) => ({ id: `player-${at}`, automated: false, roster })),
    sealedEventToken: null,
    clockFixed: false,
    round: 1,
  } as unknown as BattleView

  await captureBattleCommand(
    'player',
    'battle-id',
    { kind: 'begin-battle', firstPlayerId: 'player' },
    { ...appended, screen: { view } },
    1,
    'direct',
  )

  expect(captured('battle_started')[0]).toEqual({
    battle_id: 'battle-id',
    player_count: 4,
    automated_seats: 0,
    guest_seats: 0,
    limit: 2000,
    manual: false,
    missions_later: false,
    armies_missing: 0,
    sealed_event: false,
    refereed: false,
    round: 1,
    clock_limit_minutes: null,
    clock_fixed: false,
    saved_armies: 2,
    variant_armies: 1,
    armies_with_variants: 1,
    delivery: 'direct',
  })
})

it('tells a battle begun before its armies from a manual one, and says when it deals its missions', async () => {
  const view = (settings: object, rosters: (object | null)[]) =>
    ({
      settings: { playerCount: 2, limit: null, ...settings },
      players: rosters.map((roster, at) => ({ id: `player-${at}`, automated: false, roster })),
      sealedEventToken: null,
      clockFixed: false,
      round: 1,
    }) as unknown as BattleView
  const begin: Command = { kind: 'begin-battle', firstPlayerId: 'player', missions: 'later' }
  const open = view({ manual: true, missionsLater: true }, [{ name: 'List', text: '' }, null])
  await captureBattleCommand('player', 'battle-id', begin, { ...appended, screen: { view: open } }, 1, 'direct')
  expect(captured('battle_started')).toEqual([expect.objectContaining({ manual: true, missions_later: true, armies_missing: 1 })])

  const list = { name: 'List', text: '' }
  const cards = { kind: 'set-prep' } as unknown as Command
  await captureBattleCommand(
    'player',
    'battle-id',
    cards,
    { ...appended, dealt: true, screen: { view: view({}, [list, list]) } },
    1,
    'direct',
  )
  // Cards repaired in a battle that deals its missions already change nothing over.
  await captureBattleCommand('player', 'battle-id', cards, { ...appended, screen: { view: view({}, [list, list]) } }, 1, 'direct')
  expect(captured('battle_missions_dealt')).toEqual([expect.objectContaining({ battle_id: 'battle-id', manual: false, round: 1 })])
})

it('sends no army counts when any saved list cannot be read, so a failed read never looks like none', async () => {
  const view = {
    settings: { playerCount: 2, limit: 2000, manual: false },
    players: ['their-base', 'unreadable'].map((id, at) => ({
      id: `player-${at}`,
      automated: false,
      roster: { name: 'List', text: '', id, built: {} },
    })),
    sealedEventToken: null,
    round: 1,
  } as unknown as BattleView

  await captureBattleCommand(
    'player',
    'battle-id',
    { kind: 'begin-battle', firstPlayerId: 'player' },
    { ...appended, screen: { view } },
    1,
    'direct',
  )

  const started = captured('battle_started')[0]
  for (const count of ['saved_armies', 'variant_armies', 'armies_with_variants']) expect(started).not.toHaveProperty(count)
})

it('says whether an attached list is a variant and how big its group is, without naming it', async () => {
  const command = { kind: 'attach-roster', roster: { name: 'List', text: '', id: 'base', built: { units: [] } } } as unknown as Command

  await captureBattleCommand('player', 'battle-id', command, appended, 1, 'direct')

  expect(captured('battle_roster_attached')[0]).toEqual({
    battle_id: 'battle-id',
    variant: false,
    has_variants: true,
    variant_group_size: 2,
    has_custom_units: false,
    has_combat_patrol: false,
    delivery: 'direct',
  })
})

it('says whether an attached list holds a custom unit', async () => {
  const built = {
    units: [],
    picks: [{ entryId: 'plain' }, { entryId: 'champion', custom: { points: 0, abilities: [{ name: 'Oath', description: '' }] } }],
  }
  const command = {
    kind: 'attach-roster',
    roster: { name: 'List', text: '', built, lentBy: { id: 'opponent', name: 'Opponent' } },
  } as unknown as Command

  await captureBattleCommand('player', 'battle-id', command, appended, 1, 'direct')

  expect(captured('battle_roster_attached')[0]).toMatchObject({ has_custom_units: true })
})

it('says nothing of the variants of a list a friend lent', async () => {
  const lentBy = { id: 'opponent', name: 'Opponent' }
  const command = {
    kind: 'attach-roster',
    roster: { name: 'List', text: '', id: 'their-base', built: { units: [] }, lentBy },
  } as unknown as Command

  await captureBattleCommand('player', 'battle-id', command, appended, 1, 'direct')

  expect(captured('battle_roster_attached')[0]).toEqual({
    battle_id: 'battle-id',
    has_custom_units: false,
    has_combat_patrol: false,
    delivery: 'direct',
  })
})
