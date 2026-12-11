import { beforeEach, expect, it, vi } from 'vitest'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { reduceBattle, type Command } from '../core/battle'
import { ALICE, BOB, NAMES, PLAYERS, factionOnly, log, roster, started, turns } from '../core/battle.fixtures'
import type { MissionAward } from '../core/scoring'
import { battleView } from '../core/battleView'

const { submit, seatedBattle, createBattle, capture, rules } = vi.hoisted(() => ({
  submit: vi.fn(),
  seatedBattle: vi.fn(),
  createBattle: vi.fn(),
  capture: vi.fn(),
  rules: { value: null } as { value: unknown },
}))
vi.mock('./publishedTextFiles', () => ({
  publishedTextLocations: async () => ({ files: {}, holds: () => false, recordsHolding: () => [] }),
}))
vi.mock('./servedVsData', () => ({
  servedVsDataSummaries: async () => null,
  answerRuleSummary: async () => () => null,
  withReminderSummaries: async <T>(screen: T) => screen,
}))
vi.mock('./app', () => ({
  app: () => ({
    service: { submit, seatedBattle, createBattle },
    telemetry: {
      posthog: {
        capture: (message: { distinctId: string; event: string; properties?: object }) =>
          capture(message.distinctId, message.event, message.properties),
      },
    },
    rulesFor: async () => rules.value,
    battleDetachmentDataFor: async () => null,
  }),
}))

import { AgentTools } from './agentTools'
import { registerBattleTools } from './battleTools'
import { ANNA, BEN, begun } from './referee.fixtures'

beforeEach(() => {
  capture.mockReset()
  rules.value = null
})

async function call(userId: string, name: string, args: object) {
  return mcp(userId, 'tools/call', { name, arguments: args })
}

async function mcp(userId: string, method: string, params: object) {
  const server = new McpServer({ name: 'battle-test', version: '1.0.0' })
  const tools = new AgentTools()
  registerBattleTools(tools, userId)
  tools.registerMcp(server, 'https://praetorium.gg', { scopes: {}, challenge: 'Bearer' })
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  try {
    const response = await transport.handleRequest(
      new Request('https://praetorium.gg/mcp', {
        method: 'POST',
        headers: {
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json',
          'MCP-Protocol-Version': '2025-06-18',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      }),
    )
    return response.json()
  } finally {
    await server.close()
  }
}

/** The service's answer for a battle folded from this log, read from `viewer`'s seat. */
function seated(viewer: string, entries: [string, Command][], missions: { side: number; mission: { id: string } | null }[] = []) {
  const state = reduceBattle(PLAYERS, log(...entries))
  seatedBattle.mockResolvedValueOnce({
    screen: { kind: 'battle', view: battleView({ token: 'battle-1' }, NAMES, state, viewer), missions },
    state,
  })
}

const battleAction = (command: object) => call('player-1', 'submit_battle_action', { token: 'battle-1', expectedSeq: 4, command })

it('shows only the secondaries due for the previous player turn', async () => {
  const card = (key: string, playerTurn: 'your-turn' | 'opponent-turn') => ({
    key,
    name: key,
    awards: [
      {
        vp: 4,
        per: null,
        mode: null,
        max: null,
        group: null,
        criteria: 'Condition',
        trigger: { timing: 'end-of-turn', phase: null, playerTurn, roundMin: 1, roundMax: 1 },
      },
    ] satisfies MissionAward[],
  })
  seated(ALICE, [
    ...started(),
    [
      ALICE,
      {
        kind: 'set-prep',
        primary: null,
        stratagems: [],
        secondaryMode: 'fixed',
        secondaries: [card('Opponent turn', 'opponent-turn'), card('Own turn', 'your-turn')],
      },
    ],
    ...turns(6, ALICE),
    [BOB, { kind: 'settle-opponent-turn' }],
    ...turns(6, BOB),
  ])
  const payload = await call(ALICE, 'get_my_battle', { token: 'battle-1' })
  expect(payload.result.structuredContent.next.settlement).toMatchObject({
    playerId: ALICE,
    round: 1,
    scoringDue: [{ key: 'Opponent turn', category: 'secondary' }],
  })
})

it('submits New Orders against the player’s real deck at the requested sequence', async () => {
  const held = { key: 'held', name: 'Held mission' }
  const available = { key: 'available', name: 'Available mission' }
  seated(ALICE, [
    ...started(),
    [
      ALICE,
      { kind: 'set-prep', stratagems: [], primary: null, secondaryMode: 'tactical', secondaries: [], secondaryDeck: [held, available] },
    ],
    [ALICE, { kind: 'draw-secondary', secondary: held }],
  ])
  submit.mockResolvedValueOnce({ result: { outcome: 'appended' } })
  await call(ALICE, 'submit_battle_action', {
    token: 'battle-1',
    expectedSeq: 4,
    command: { kind: 'use-new-orders', stratagemKey: 'new-orders', secondaryKey: held.key },
  })
  expect(submit).toHaveBeenLastCalledWith(
    'battle-1',
    ALICE,
    4,
    { kind: 'use-new-orders', stratagemKey: 'new-orders', secondaryKey: held.key, secondary: available },
    null,
    undefined,
    true,
  )
})

it('submits a battle command with the current sequence and account identity', async () => {
  submit.mockResolvedValueOnce({ result: { outcome: 'appended' } })
  await battleAction({ kind: 'set-painted', painted: true })
  expect(submit).toHaveBeenLastCalledWith('battle-1', 'player-1', 4, { kind: 'set-painted', painted: true }, null, undefined, true)
})

it('lets an agent record an exempt command point gain that leaves the round’s +1 CP open', async () => {
  const { service, battles, token, status } = await begun()
  // Route submits to the real service, so the gain is validated and appended as the server does.
  submit.mockImplementation((...args: Parameters<typeof service.submit>) => service.submit(...args))
  const anna = async () => {
    const screen = await service.screen(token, ANNA)
    const player = screen.kind === 'battle' ? screen.view.players.find((candidate) => candidate.id === ANNA) : undefined
    return { cp: player?.cp, canGainCp: player?.canGainCp }
  }
  try {
    const listed = await mcp(ANNA, 'tools/list', {})
    type Option = { properties?: { kind?: { const?: string } } & Record<string, unknown> }
    const command = listed.result.tools.find((tool: { name: string }) => tool.name === 'submit_battle_action').inputSchema.properties
      .command as { oneOf?: Option[]; anyOf?: Option[] }
    const adjustCp = [...(command.oneOf ?? []), ...(command.anyOf ?? [])].find((option) => option.properties?.kind?.const === 'adjust-cp')
    const before = await anna()
    const expectedSeq = battles.get(token)!.log.at(-1)!.seq
    const exempt = await call(ANNA, 'submit_battle_action', { token, expectedSeq, command: { kind: 'adjust-cp', delta: 2, exempt: true } })
    const gained = await anna()
    // The round's ordinary +1 CP is still open after the exempt gain, so it appends at the next sequence.
    const ordinary = await call(ANNA, 'submit_battle_action', {
      token,
      expectedSeq: expectedSeq + 1,
      command: { kind: 'adjust-cp', delta: 1 },
    })
    expect({
      status,
      advertised: { delta: 'delta' in adjustCp!.properties!, exempt: 'exempt' in adjustCp!.properties! },
      exempt: exempt.result.structuredContent?.result?.outcome,
      logged: battles.get(token)!.log.find((entry) => entry.seq === expectedSeq + 1)?.command,
      gained: { cp: gained.cp! - before.cp!, canGainCp: gained.canGainCp },
      ordinary: ordinary.result.structuredContent?.result?.outcome,
    }).toEqual({
      status: 'playing',
      advertised: { delta: true, exempt: true },
      exempt: 'appended',
      logged: { kind: 'adjust-cp', delta: 2, exempt: true },
      gained: { cp: 2, canGainCp: true },
      ordinary: 'appended',
    })
  } finally {
    submit.mockReset()
  }
})

it('refuses a misspelled command point field rather than dropping it into an ordinary gain on the sender’s seat', async () => {
  const { service, battles, token } = await begun()
  // Route submits to the real service, so anything the tool let through would append as the server does.
  submit.mockReset()
  submit.mockImplementation((...args: Parameters<typeof service.submit>) => service.submit(...args))
  try {
    const before = structuredClone(battles.get(token)!.log)
    const expectedSeq = before.at(-1)!.seq
    const send = async (command: object) => {
      const { result } = await call(ANNA, 'submit_battle_action', { token, expectedSeq, command })
      // The SDK wraps a schema refusal in McpError, which prefixes the InvalidParams code to its message.
      return { isError: result.isError, validation: result.content?.[0]?.text?.startsWith('MCP error -32602: Input validation error') }
    }
    const refused = { isError: true, validation: true }
    expect({
      misspelledExempt: await send({ kind: 'adjust-cp', delta: 1, exmpt: true }),
      misspelledPlayer: await send({ kind: 'adjust-cp', delta: 1, playerID: BEN }),
      log: battles.get(token)!.log,
    }).toEqual({ misspelledExempt: refused, misspelledPlayer: refused, log: before })
  } finally {
    submit.mockReset()
  }
})

it('counts a battle an agent creates as a direct creation of that battle', async () => {
  createBattle.mockResolvedValueOnce({ battleId: 'battle-id', token: 'battle-1' })
  await call('player-1', 'create_battle', { opponentId: 'opponent', casual: true })
  expect(capture.mock.calls.map(([, event, { battle_id, delivery, via }]) => [event, battle_id, delivery, via])).toEqual([
    ['battle_created', 'battle-id', 'direct', 'agent'],
  ])
})

it('reports a battle command an agent records against its battle', async () => {
  submit.mockResolvedValueOnce({ result: { outcome: 'appended', seq: 5 }, battleId: 'battle-id' })
  await battleAction({ kind: 'set-painted', painted: true })
  expect(capture.mock.calls.map(([, event, { battle_id }]) => [event, battle_id])).toEqual([['battle_command_submitted', 'battle-id']])
})

it('keeps the internal battle id out of an agent’s battle action answer', async () => {
  submit.mockResolvedValueOnce({ result: { outcome: 'appended', seq: 5 }, battleId: 'battle-id' })
  const response = await battleAction({ kind: 'set-painted', painted: true })
  expect(response.result.structuredContent).not.toHaveProperty('battleId')
})

it('reports a battle an agent’s command finished, with its battle and why', async () => {
  submit.mockResolvedValueOnce({ result: { outcome: 'appended', seq: 5 }, battleId: 'battle-id', finished: 'completed' })
  await battleAction({ kind: 'advance' })
  expect(capture).toHaveBeenLastCalledWith('player-1', 'battle_finished', {
    battle_id: 'battle-id',
    reason: 'completed',
    delivery: 'direct',
    via: 'agent',
  })
})

it('changes only the battle settings an agent names', async () => {
  seated(ALICE, [
    [
      ALICE,
      {
        kind: 'configure-battle',
        limit: 2000,
        missionPackId: 'chapter-approved',
        terrainLayoutId: null,
        twistId: null,
        clockLimitMinutes: null,
      },
    ],
  ])
  submit.mockResolvedValueOnce({ result: { outcome: 'appended' } })
  await battleAction({ kind: 'configure-battle', missionPackId: 'pariah-nexus' })
  expect(submit.mock.lastCall?.[3]).toMatchObject({ limit: 2000, missionPackId: 'pariah-nexus' })
})

it('drops a twist when an agent changes the mission pack, as the setup page does', async () => {
  seated(ALICE, [
    [
      ALICE,
      {
        kind: 'configure-battle',
        limit: 2000,
        missionPackId: 'chapter-approved',
        terrainLayoutId: null,
        twistId: 'fog',
        clockLimitMinutes: null,
      },
    ],
  ])
  submit.mockResolvedValueOnce({ result: { outcome: 'appended' } })
  await battleAction({ kind: 'configure-battle', missionPackId: 'pariah-nexus' })
  expect(submit.mock.lastCall?.[3]).toMatchObject({ missionPackId: 'pariah-nexus', twistId: null })
})

it('clears the pack and layout when an agent switches a battle to manual tracking', async () => {
  seated(ALICE, [
    [
      ALICE,
      {
        kind: 'configure-battle',
        limit: 2000,
        missionPackId: 'chapter-approved',
        terrainLayoutId: null,
        twistId: null,
        clockLimitMinutes: null,
      },
    ],
    [ALICE, { kind: 'set-battlefield', patternId: 'pattern-1', terrainLayoutId: 'layout-1' }],
  ])
  submit.mockResolvedValueOnce({ result: { outcome: 'appended' } })
  await battleAction({ kind: 'configure-battle', manual: true })
  expect(submit.mock.lastCall?.[3]).toMatchObject({ manual: true, missionPackId: null, terrainLayoutId: null, twistId: null })
})

it('prepares a side’s mission cards from its matchup and the whole secondary deck', async () => {
  const card = (key: string) => ({ key, name: key, awards: [] })
  rules.value = { primaries: [card('take-and-hold')], secondaries: [card('assassination'), card('bring-it-down')] }
  seated(
    ALICE,
    [
      [ALICE, roster('Ultramarines')],
      [BOB, roster('Death Guard')],
    ],
    [{ side: 0, mission: { id: 'take-and-hold' } }],
  )
  submit.mockResolvedValueOnce({ result: { outcome: 'appended' } })
  await battleAction({ kind: 'set-secondaries', mode: 'tactical', playerId: ALICE })
  expect(submit.mock.lastCall?.[3]).toEqual({
    kind: 'set-prep',
    playerId: ALICE,
    stratagems: [],
    secondaries: [],
    secondaryDeck: [card('assassination'), card('bring-it-down')],
    primary: card('take-and-hold'),
    secondaryMode: 'tactical',
  })
})

it('refuses a fixed secondary the card cannot be taken as, before recording anything', async () => {
  const card = (key: string, mode: string) => ({ key, name: key, awards: [{ mode }] })
  rules.value = { primaries: [], secondaries: [card('assassination', 'fixed'), card('cleanse', 'tactical')] }
  seated(ALICE, [[ALICE, roster('Ultramarines')]])
  submit.mockClear()
  const response = await battleAction({ kind: 'set-secondaries', mode: 'fixed', fixed: ['assassination', 'cleanse'], playerId: ALICE })
  expect([response.result.content[0].text, submit.mock.calls.length]).toEqual([
    'cleanse cannot be taken fixed; use a key from next.secondaryOptions where fixed is true',
    0,
  ])
})

it('tells an agent a battle cannot begin until both armies are in', async () => {
  seated(ALICE, [[ALICE, roster('Ultramarines')]])
  const response = await call(ALICE, 'get_my_battle', { token: 'battle-1' })
  expect(response.result.structuredContent.next.begin.refusal).toBe('both armies need a list')
})

it('lets an agent begin a duel of faction-only armies from its missions and first turn alone', async () => {
  // Bob's place is one Alice plays, so both armies may be a faction alone and there are no units to place.
  const state = reduceBattle(
    PLAYERS,
    log(
      [ALICE, factionOnly('Orks')],
      [ALICE, { ...factionOnly('Necrons'), playerId: BOB }],
      [ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }],
    ),
    undefined,
    [BOB],
  )
  const players = NAMES.map((player) => ({ ...player, automated: player.id === BOB }))
  seatedBattle.mockResolvedValueOnce({
    screen: { kind: 'battle', view: battleView({ token: 'battle-1' }, players, state, ALICE), missions: [] },
    state,
  })
  const { next } = (await call(ALICE, 'get_my_battle', { token: 'battle-1' })).result.structuredContent
  const steps = new Map((next.steps as { step: string; done: boolean }[]).map(({ step, done }) => [step, done]))
  expect([next.begin.refusal, steps.get('Battlefield'), steps.get('Defender'), steps.has('Reserves'), steps.has('Deploy')]).toEqual([
    null,
    true,
    true,
    false,
    false,
  ])
})

it('offers either seat the active player’s phase to end', async () => {
  seated(BOB, started())
  const response = await call(BOB, 'get_my_battle', { token: 'battle-1' })
  expect(response.result.structuredContent.next.allowed).toContain('advance')
})
