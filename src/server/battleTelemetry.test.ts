import { beforeEach, expect, it, vi } from 'vitest'
import type { Command } from '../core/battle'
import type { BattleView } from '../core/battleView'
import { captureBattleCommand } from './battleTelemetry'

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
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
    service: {
      rosterService: {
        // Like the real read, a group comes back only from its owner's library.
        rosterGroup: async (userId: string, roster: { id: string; baseRosterId: string | null }) =>
          (mocks.groups.get(`${userId}/${roster.baseRosterId ?? roster.id}`) ?? []).map((id) => ({ id })),
      },
    },
    telemetry: {
      posthog: {
        capture: (message: { distinctId: string; event: string; properties?: object }) =>
          mocks.capture(message.distinctId, message.event, message.properties),
      },
    },
  }),
}))

const appended = { result: { outcome: 'appended', seq: 1 } } as const
const submitted = () => mocks.capture.mock.calls.find(([, event]) => event === 'battle_command_submitted')?.[2]
const finishes = () => mocks.capture.mock.calls.filter(([, event]) => event === 'battle_finished').map(([, , properties]) => properties)

beforeEach(() => mocks.capture.mockReset())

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

it('marks an action recorded against an earlier phase', async () => {
  const missed = { round: 1, turn: 'player', phase: 'command' } as const
  await captureBattleCommand('player', 'battle-id', { kind: 'adjust-cp', playerId: 'player', delta: 1, missed }, appended, 1, 'direct')

  expect(submitted()).toMatchObject({ missed: true })
})

it('counts the units an attached list starts embarked, without naming them', async () => {
  const units = [{ key: 'u0', startsEmbarkedIn: 'u2' }, { key: 'u1', startsEmbarkedIn: 'u2' }, { key: 'u2' }]
  const command = { kind: 'attach-roster', roster: { built: { units } } } as unknown as Command

  await captureBattleCommand('player', 'battle-id', command, appended, 1, 'sync')

  expect(submitted()).toMatchObject({ listed_embark_count: 2 })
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
  // An organizer fixed the clock, so the start says so beside its limit.
  const view = {
    settings: { playerCount: 4, limit: 2000, manual: false, clockLimitMinutes: 90 },
    players: rosters.map((roster, at) => ({ id: `player-${at}`, automated: false, roster })),
    sealedEventToken: null,
    clockFixed: true,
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

  expect(mocks.capture.mock.calls.find(([, event]) => event === 'battle_started')?.[2]).toEqual({
    battle_id: 'battle-id',
    player_count: 4,
    automated_seats: 0,
    guest_seats: 0,
    limit: 2000,
    manual: false,
    sealed_event: false,
    refereed: false,
    round: 1,
    clock_limit_minutes: 90,
    clock_fixed: true,
    saved_armies: 2,
    variant_armies: 1,
    armies_with_variants: 1,
    delivery: 'direct',
  })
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

  const started = mocks.capture.mock.calls.find(([, event]) => event === 'battle_started')?.[2]
  for (const count of ['saved_armies', 'variant_armies', 'armies_with_variants']) expect(started).not.toHaveProperty(count)
})

it('says whether an attached list is a variant and how big its group is, without naming it', async () => {
  const command = { kind: 'attach-roster', roster: { name: 'List', text: '', id: 'base', built: { units: [] } } } as unknown as Command

  await captureBattleCommand('player', 'battle-id', command, appended, 1, 'direct')

  expect(mocks.capture.mock.calls.find(([, event]) => event === 'battle_roster_attached')?.[2]).toEqual({
    battle_id: 'battle-id',
    variant: false,
    has_variants: true,
    variant_group_size: 2,
    delivery: 'direct',
  })
})

it('says nothing of the variants of a list a friend lent', async () => {
  const lentBy = { id: 'opponent', name: 'Opponent' }
  const command = {
    kind: 'attach-roster',
    roster: { name: 'List', text: '', id: 'their-base', built: { units: [] }, lentBy },
  } as unknown as Command

  await captureBattleCommand('player', 'battle-id', command, appended, 1, 'direct')

  expect(mocks.capture.mock.calls.find(([, event]) => event === 'battle_roster_attached')?.[2]).toEqual({
    battle_id: 'battle-id',
    delivery: 'direct',
  })
})
