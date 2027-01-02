import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { emptyLocalState, type LocalState } from '../../contracts/localState'
import type { BattleWorkspace } from '../../contracts/battleWorkspace'
import { REPLAY_BATCH_SIZE } from '../../contracts/battles'
import { expandReplayFrames } from '../../core/replayFrames'
import { ALICE, BOB, CAROL, NAMES, configureBattle, log, started, turns } from '../../core/battle.fixtures'
import { savingAtOnce } from './localState.fixtures'
import { configureLocalRuntime, stopLocalRuntime } from './localRuntime'
import { battleReport, createBattle, replayBattleAt, replayBattleBatch, withUnsyncedBattles } from './battleFunctions'

const DAVE = 'dave'
const store = vi.hoisted(() => ({
  state: undefined as unknown as LocalState,
  friends: [
    { id: 'bob', name: 'Bob' },
    { id: 'carol', name: 'Carol' },
    { id: 'dave', name: 'Dave' },
  ],
  hiddenListGames: [] as unknown[],
}))
vi.mock('./localStorage', () => ({
  localStateStorage: () =>
    savingAtOnce({
      read: async () => store.state,
      change: async (update) => (store.state = { ...update(store.state), revision: store.state.revision + 1 }),
    }),
}))
vi.mock('../nativeBridge', () => ({ nativeBridgeVersion: () => undefined }))
// What the service answers is told apart from the device's own by its shape: an empty report, nothing to replay.
vi.mock('../../server/functions', () => ({
  battleReport: async () => [],
  replayBattleAt: async () => ({ kind: 'unavailable' }),
  replayBattleBatch: async () => ({ kind: 'unavailable' }),
  createBattle: async () => ({ battleId: 'service', token: 'service' }),
  opponents: async () => store.friends,
  sealedEventBattleOptions: async () => store.hiddenListGames,
}))
vi.mock('../../server/functions/offline', () => ({
  syncAction: () => new Promise(() => {}),
  syncBattleCommand: () => new Promise(() => {}),
  syncRoster: vi.fn(),
  battleWorkspace: vi.fn(),
}))
vi.mock('./construction', () => ({
  hasLocalConstruction: () => true,
  localRules: () => null,
  loadLocalRules: async () => null,
  battleRules: async () => null,
}))

const client = new QueryClient()
beforeEach(() => {
  store.state = emptyLocalState(ALICE)
  client.clear()
  client.setQueryData(['me'], { id: ALICE, name: 'Alice' })
  client.setQueryData(['opponents'], store.friends)
  client.setQueryData(['sealed-events'], [])
})
afterEach(() => {
  stopLocalRuntime()
  vi.unstubAllGlobals()
  store.hiddenListGames = []
})

function connect(onLine: boolean) {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine })
  configureLocalRuntime(client, () => {})
}

/** Begun, then two phases played: five commands, the last four of them after the battle began. */
const history = log(...started(), ...turns(2, ALICE))
function hold(token: string, { synced = history.length, pending = false } = {}): BattleWorkspace {
  const workspace = {
    battle: { id: token, token, createdAt: 0 },
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: history,
    serverSeq: synced,
    serverNow: 10,
  }
  store.state.documents[`battle:${token}`] = { data: workspace, serverVersion: synced }
  if (pending)
    store.state.operations.push({
      id: token,
      resource: `battle:${token}`,
      kind: 'battleCommand',
      input: {},
      createdAt: 1,
      status: 'pending',
    })
  return workspace
}

/** A refusal reads as its message, so a read that throws fails the comparison like a wrong answer. */
const refused = (error: Error) => error.message
const reads = {
  report: () => battleReport({ data: { token: 'token' } }).then((report) => report.length > 0, refused),
  replay: () => replayBattleAt({ data: { token: 'token', seq: 4 } }).then((frame) => frame.kind === 'replay', refused),
  batch: () => replayBattleBatch({ data: { token: 'token', seqs: [4] } }).then((batch) => batch.kind === 'replay-batch', refused),
}
it.each([
  { when: 'offline', onLine: false, pending: false, device: true },
  { when: 'connected with a command waiting to sync', onLine: true, pending: true, device: true },
  { when: 'connected with a clean copy', onLine: true, pending: false, device: false },
])('answers the report and replays from the device only when $when', async ({ onLine, pending, device }) => {
  connect(onLine)
  hold('token', { pending })
  expect({ report: await reads.report(), replay: await reads.replay(), batch: await reads.batch() }).toEqual({
    report: device,
    replay: device,
    batch: device,
  })
})

it('reports a command the service has not received yet', async () => {
  connect(true)
  hold('token', { synced: history.length - 1, pending: true })
  expect((await battleReport({ data: { token: 'token' } })).at(-1)?.seq).toBe(history.length)
})

it('replays a battle on the device as it stood at the asked command, with its clock stopped', async () => {
  connect(false)
  hold('token')
  const frame = await replayBattleAt({ data: { token: 'token', seq: 4 } })
  expect(frame).toMatchObject({ kind: 'replay', view: { seq: 4 }, clock: { running: null } })
  expect(frame.kind === 'replay' ? frame.report.at(-1)?.seq : null).toBe(4)
})

it('sends a batch of device replays that expands to the same frames as replaying each moment', async () => {
  connect(false)
  hold('token')
  const frames = await replayBattleBatch({ data: { token: 'token', seqs: [3, 5] } }).then(
    (batch) => (batch.kind === 'replay-batch' ? expandReplayFrames(batch.first, batch.deltas) : batch),
    refused,
  )
  const single = await Promise.all([3, 5].map((seq) => replayBattleAt({ data: { token: 'token', seq } })))
  // The batch crosses the wire as JSON, so it is compared with what JSON keeps of the single frames.
  expect(frames).toEqual(JSON.parse(JSON.stringify(single)))
})

it('replays a full batch on the device', async () => {
  connect(false)
  hold('token')
  const seqs = Array.from({ length: REPLAY_BATCH_SIZE }, () => 4)
  expect(await replayBattleBatch({ data: { token: 'token', seqs } }).then((batch) => batch.kind, refused)).toBe('replay-batch')
})

it.each([
  { asked: 'no moments', seqs: [] },
  { asked: 'more moments than a batch holds', seqs: Array.from({ length: REPLAY_BATCH_SIZE + 1 }, () => 4) },
  { asked: 'a moment the battle never reached', seqs: [4, history.length + 1] },
])('refuses a device replay batch of $asked', async ({ seqs }) => {
  connect(false)
  hold('token')
  await expect(replayBattleBatch({ data: { token: 'token', seqs } })).rejects.toThrow('No such battle event.')
})

const savedBattle = (token: string) => store.state.documents[`battle:${token}`]?.data as BattleWorkspace
const seats = (workspace: BattleWorkspace) => workspace.players.map(({ id, side }) => [id, side])

it('starts a one-on-one battle on the device and queues it to sync', async () => {
  connect(false)
  const created = await createBattle({ data: { opponentId: BOB, missionPackId: 'pack' } })
  const workspace = savedBattle(created.token)
  expect({
    queued: store.state.operations.map(({ kind, resource }) => [kind, resource]),
    id: workspace.battle.id === created.battleId,
    seats: seats(workspace),
    setup: workspace.log.map((entry) => entry.command),
  }).toEqual({
    queued: [['createBattle', `battle:${created.token}`]],
    id: true,
    seats: [
      [ALICE, 0],
      [BOB, 1],
    ],
    setup: [{ ...configureBattle({ limit: null, missionPackId: 'pack' }), teamBattle: false, playerCount: 2, sizeFromSides: true }],
  })
})

it('seats an ally game on the device as a team battle, scored by hand when asked', async () => {
  connect(false)
  const created = await createBattle({ data: { allyId: CAROL, opponentIds: [BOB, DAVE], manual: true, missionPackId: 'pack' } })
  const workspace = savedBattle(created.token)
  expect({ seats: seats(workspace), setup: workspace.log.map((entry) => entry.command) }).toEqual({
    seats: [
      [ALICE, 0],
      [CAROL, 0],
      [BOB, 1],
      [DAVE, 1],
    ],
    setup: [{ ...configureBattle({ limit: null }), teamBattle: true, playerCount: 4, sizeFromSides: true, manual: true }],
  })
})

it.each([
  { who: 'someone who is not a saved friend', data: { opponentId: 'stranger' } },
  { who: 'the same player twice', data: { opponentIds: [BOB], allyId: BOB } },
  { who: 'the player themselves', data: { opponentId: ALICE } },
  { who: 'nobody', data: {} },
])('refuses to start a battle on the device against $who', async ({ data }) => {
  connect(false)
  await expect(createBattle({ data })).rejects.toThrow('Choose saved friends for this battle.')
  expect(store.state.operations).toEqual([])
})

it('leaves a group game to the service', async () => {
  connect(false)
  expect(await createBattle({ data: { opponentId: BOB, groupToken: 'group' } })).toEqual({ battleId: 'service', token: 'service' })
  expect(store.state.operations).toEqual([])
})

it('refuses a matchup that belongs to a hidden-list game unless the battle is casual', async () => {
  connect(true)
  store.hiddenListGames = [{ token: 'game' }]
  await expect(createBattle({ data: { opponentId: BOB } })).rejects.toThrow('Start this matchup from its hidden-list game')
  const casual = createBattle({ data: { opponentId: BOB, casual: true } })
  expect(await casual.then((created) => seats(savedBattle(created.token)), refused)).toEqual([
    [ALICE, 0],
    [BOB, 1],
  ])
})

it('lists battles waiting to sync over the service page, newest first, adding device-only ones to the first page', async () => {
  connect(false)
  hold('device', { synced: 0, pending: true })
  hold('clean')
  store.state.documents['battle:gone'] = { data: null, serverVersion: 1 }
  store.state.operations.push({ id: 'gone', resource: 'battle:gone', kind: 'deleteBattle', input: {}, createdAt: 1, status: 'pending' })
  const page = {
    battles: [
      { token: 'old', lastActivity: 1 },
      { token: 'gone', lastActivity: 2 },
      { token: 'clean', lastActivity: 3, players: ['As the service has it'] },
    ],
    nextCursor: null,
  } as never
  const first = await withUnsyncedBattles(page, store.state, true)
  const later = await withUnsyncedBattles(page, store.state, false)
  expect({
    first: first.battles.map((battle) => [battle.token, battle.players]),
    later: later.battles.map((battle) => battle.token),
  }).toEqual({
    first: [
      ['device', ['Alice', 'Bob']],
      ['clean', ['As the service has it']],
      ['old', undefined],
    ],
    later: ['clean', 'old'],
  })
})
