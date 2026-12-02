import { beforeEach, expect, it, vi } from 'vitest'
import type { Command } from '../core/battle'
import type { BattleView } from '../core/battleView'
import { captureBattleCommand } from './battleTelemetry'

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
  // A base with one variant, a list standing alone, and a variant whose base was deleted, leaving it alone in its group.
  rosters: new Map([
    ['base', { id: 'base', userId: 'player', baseRosterId: null }],
    ['variant', { id: 'variant', userId: 'opponent', baseRosterId: 'other-base' }],
    ['alone', { id: 'alone', userId: 'player', baseRosterId: null }],
    ['orphan', { id: 'orphan', userId: 'player', baseRosterId: 'deleted-base' }],
  ]),
  groups: new Map([
    ['base', ['base', 'base-variant']],
    ['other-base', ['other-base', 'variant']],
    ['alone', ['alone']],
    ['deleted-base', ['orphan']],
  ]),
}))
vi.mock('./app', () => ({
  app: () => ({
    repository: {
      roster: async (id: string) => mocks.rosters.get(id),
      rosterGroupByUser: async (_userId: string, base: string) => (mocks.groups.get(base) ?? []).map((id) => ({ id })),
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

it('counts the armies a battle begins with by the variants they were fielded from, without naming a list', async () => {
  const fielded = ['base', 'variant', 'alone', 'orphan', 'deleted', undefined]
  const view = {
    settings: { playerCount: 6, limit: 2000 },
    players: fielded.map((id, at) => ({ id: `player-${at}`, automated: false, roster: id ? { name: 'List', text: '', id } : null })),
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

  expect(mocks.capture.mock.calls.find(([, event]) => event === 'battle_started')?.[2]).toMatchObject({
    saved_armies: 4,
    variant_armies: 2,
    armies_with_variants: 1,
  })
})

it('says whether an attached list is a variant and how big its group is', async () => {
  const command = { kind: 'attach-roster', roster: { name: 'List', text: '', id: 'base' } } as Command

  await captureBattleCommand('player', 'battle-id', command, appended, 1, 'direct')

  expect(mocks.capture.mock.calls.find(([, event]) => event === 'battle_roster_attached')?.[2]).toMatchObject({
    variant: false,
    has_variants: true,
    variant_group_size: 2,
  })
})
