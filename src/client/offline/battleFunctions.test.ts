import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { emptyLocalState } from '../../contracts/localState'
import { configureLocalRuntime } from './localRuntime'
import { predictedBattle, projectBattles, replayedBattle, workspaceScreen } from './battleFunctions'
import { battleRequest, type BattleAnswer, newestAnswer, watchBattleAnswers } from './confirmedBattles'
import { ALICE, BOB, NAMES, log, started } from '../../core/battle.fixtures'
import type { BattleWorkspace } from '../../contracts/battleWorkspace'

const construction = vi.hoisted(() => ({ data: vi.fn(() => false), local: vi.fn(() => null), battlefield: vi.fn(() => null) }))
vi.mock('./construction', () => ({
  hasLocalConstruction: construction.data,
  localRules: construction.local,
  loadLocalRules: async () => construction.local(),
  battleRules: async () => construction.battlefield(),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  construction.data.mockReset()
  construction.data.mockReturnValue(false)
  construction.local.mockReset()
  construction.local.mockReturnValue(null)
  construction.battlefield.mockReset()
  construction.battlefield.mockReturnValue(null)
})

function runtimeClient(onLine: boolean) {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine })
  const client = new QueryClient()
  configureLocalRuntime(client, () => {})
  client.setQueryData(['me'], { id: ALICE })
  return client
}

it('keeps authoritative battle missions until local rules are available', () => {
  const client = runtimeClient(false)
  const screen = { kind: 'battle', view: { seq: 0 }, missions: [{ side: 0, mission: { id: 'primary' } }] }
  client.setQueryData(['battle', 'token'], screen)
  const state = emptyLocalState('alice')
  state.documents['battle:token'] = { data: { battle: { token: 'token' }, players: [], log: [] }, serverVersion: 0 }
  projectBattles(state)
  expect(client.getQueryData(['battle', 'token'])).toBe(screen)
})

function workspace(finished = false): BattleWorkspace {
  const history = log(
    ...started(),
    ...(finished ? [[ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: BOB }] as Parameters<typeof log>[number]] : []),
  )
  return {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: history,
    serverSeq: history.length,
    serverNow: 10,
  }
}
it('omits the replay timeline while a local battle is active', () => {
  expect(workspaceScreen(workspace(), ALICE).timeline).toBeUndefined()
})
it('preserves report labels in the finished local battle timeline', () => {
  expect(workspaceScreen(workspace(true), ALICE).timeline?.at(-1)?.text).toBe('Alice records that Bob concedes')
})

it('keeps connected authoritative battle data without constructing clean downloaded workspaces', () => {
  construction.data.mockReturnValue(true)
  const client = runtimeClient(true)
  const screen = { kind: 'battle', view: { seq: 0 }, missions: [{ side: 0, mission: { id: 'primary' } }] }
  client.setQueryData(['battle', 'token'], screen)
  const state = emptyLocalState('alice')
  state.documents['battle:token'] = { data: workspace(), serverVersion: 0 }
  projectBattles(state)
  expect({
    screen: client.getQueryData(['battle', 'token']),
    restores: construction.data.mock.calls.length,
    builds: construction.local.mock.calls.length,
  }).toEqual({ screen, restores: 0, builds: 0 })
})

it('does not restore construction data while projecting roster work without battles', () => {
  runtimeClient(true)
  const state = emptyLocalState('alice')
  state.documents['roster:army'] = { data: { id: 'army' }, serverVersion: 1 }
  projectBattles(state)
  expect(construction.data).not.toHaveBeenCalled()
})

it.each([false, true])('projects a battle that needs local rules while online=%s', (online) => {
  construction.data.mockReturnValue(true)
  const client = runtimeClient(online)
  const saved = workspace()
  const state = emptyLocalState(ALICE)
  state.documents['battle:token'] = { data: saved, serverVersion: 0 }
  if (online)
    state.operations.push({ id: 'pending', resource: 'battle:token', kind: 'battleCommand', input: {}, createdAt: 1, status: 'pending' })
  projectBattles(state)
  expect(client.getQueryData(['battle', 'token'])).toMatchObject({ kind: 'battle', view: { seq: saved.log.at(-1)!.seq } })
})

it('keeps the connected battle screen while an earlier conflict awaits review', () => {
  construction.data.mockReturnValue(true)
  const client = runtimeClient(true)
  const screen = { kind: 'battle', view: { seq: 0 }, missions: [] }
  client.setQueryData(['battle', 'token'], screen)
  const state = emptyLocalState(ALICE)
  state.documents['battle:token'] = { data: workspace(), serverVersion: 0 }
  state.operations.push({ id: 'conflict', resource: 'battle:token', kind: 'battleCommand', input: {}, createdAt: 1, status: 'conflict' })
  projectBattles(state)
  expect(client.getQueryData(['battle', 'token'])).toBe(screen)
})

it('works out a command on the device at the next sequence before the service answers', async () => {
  construction.local.mockReturnValue({ rules: { missions: new Map() } } as never)
  const battle = await predictedBattle({ workspace: workspace(), viewerId: ALICE }, { kind: 'advance' })
  expect(battle?.screen.view.seq).toBe(workspace().log.length + 1)
})

it('checks the start of a battle with the terrain of its matchup, which the rules alone lack', async () => {
  construction.local.mockReturnValue({ rules: { missions: new Map() } } as never)
  const setup = { workspace: { ...workspace(), log: [] }, viewerId: ALICE }
  const begin = { kind: 'begin-battle', firstPlayerId: ALICE, missions: 'later' } as const
  expect(await predictedBattle(setup, begin)).toBeNull()
  construction.local.mockReturnValue(null)
  construction.battlefield.mockReturnValue({ rules: { missions: new Map() } } as never)
  expect((await predictedBattle(setup, begin))?.screen.view.status).toBe('playing')
})

describe('taps replayed on a history another device wrote to first', () => {
  const rules = { missions: new Map() } as never
  const claim = { kind: 'adjust-cp', delta: 1, exempt: true } as const
  /** The kinds logged after the battle began, once `presses` are replayed on `since`. */
  function replayed(since: Parameters<typeof log>, presses: Parameters<typeof replayedBattle>[2]) {
    runtimeClient(true)
    const history = log(...started(), ...since)
    const answer = {
      screen: { kind: 'battle', view: { seq: history.length, viewerId: ALICE } },
      workspace: { ...workspace(), log: history },
    }
    const leave = watchBattleAnswers('token')
    newestAnswer(battleRequest('token', ALICE), answer as unknown as BattleAnswer)
    const battle = replayedBattle('token', history.length, presses)
    leave()
    return battle && battle.workspace.log.slice(started().length).map(({ by, command }) => `${by} ${command.kind}`)
  }
  const sentAt = started().length

  it('puts a waiting tap after the other seat’s of the same kind, and one on its way once only where that history holds it', () => {
    const presses = [
      { command: claim, rules, sentAt },
      { command: { kind: 'advance' }, rules },
    ] as const
    const waiting = presses.map(({ command }) => ({ command, rules }))
    expect(replayed([[BOB, claim]], waiting)).toEqual([`${BOB} adjust-cp`, `${ALICE} adjust-cp`, `${ALICE} advance`])
    // Sent before the other seat's and not in that history, so it can only come back stale, with those behind it.
    expect(replayed([[BOB, claim]], presses)).toBeNull()
    // A correction's later step is sent again instead, so it stays.
    const [step, next] = presses
    expect(replayed([[BOB, claim]], [{ ...step, resent: true }, next])).toEqual([
      `${BOB} adjust-cp`,
      `${ALICE} adjust-cp`,
      `${ALICE} advance`,
    ])
    expect(
      replayed(
        [
          [ALICE, claim],
          [BOB, claim],
        ],
        presses,
      ),
    ).toEqual([`${ALICE} adjust-cp`, `${BOB} adjust-cp`, `${ALICE} advance`])
  })

  it('leaves out a tap the new history refuses, and shows none where none is left', () => {
    const begin = { command: { kind: 'begin-battle', firstPlayerId: ALICE }, rules } as const
    expect(replayed([[BOB, claim]], [begin, { command: claim, rules }])).toEqual([`${BOB} adjust-cp`, `${ALICE} adjust-cp`])
    expect(replayed([[BOB, claim]], [begin])).toBeNull()
  })
})
