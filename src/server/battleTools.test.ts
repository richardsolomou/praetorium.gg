import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { reduceBattle, type Command } from '../core/battle'
import { ALICE, BOB, NAMES, PLAYERS, factionOnly, log, roster, started, turns } from '../core/battle.fixtures'
import type { MissionAward } from '../core/scoring'
import { battleView } from '../core/battleView'
import type { RosterReminder } from '../core/reminders'
import composition from '../../catalogue/composition.json' with { type: 'json' }
import { completeSteps } from '../shared/steps'
import { vsDataReleaseFiles, writeFiles } from './vsData.fixtures'
import { checkVsDataRelease, compactVsDataRelease } from './vsDataRelease'
import { vsDataSummariesSteps, type VsDataSummaries } from './vsDataSummaries'

const { submit, seatedBattle, createBattle, capture, rules, summaries } = vi.hoisted(() => ({
  submit: vi.fn(),
  seatedBattle: vi.fn(),
  createBattle: vi.fn(),
  capture: vi.fn(),
  rules: { value: null } as { value: unknown },
  summaries: { value: null } as { value: VsDataSummaries | null },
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
    vsDataSummaries: async () => summaries.value,
  }),
}))

import { AgentTools } from './agentTools'
import { registerBattleTools } from './battleTools'
import { ANNA, BEN, begun } from './referee.fixtures'

const directories: string[] = []

beforeEach(() => {
  capture.mockReset()
  rules.value = null
  summaries.value = null
})

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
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

/** A battle screen as the service returns it with every answer, here of a battle just begun. */
const begunScreen = () => ({
  kind: 'battle',
  view: battleView({ token: 'battle-1' }, NAMES, reduceBattle(PLAYERS, log(...started())), ALICE),
  missions: [],
})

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
  submit.mockResolvedValueOnce({ screen: begunScreen(), result: { outcome: 'appended' } })
  await call(ALICE, 'submit_battle_action', {
    token: 'battle-1',
    expectedSeq: 4,
    command: { kind: 'use-new-orders', secondaryKey: held.key },
  })
  expect(submit).toHaveBeenLastCalledWith(
    'battle-1',
    ALICE,
    4,
    { kind: 'use-new-orders', secondaryKey: held.key, secondary: available },
    null,
    undefined,
    true,
    undefined,
  )
})

it('submits a battle command with the current sequence and account identity', async () => {
  submit.mockResolvedValueOnce({ screen: begunScreen(), result: { outcome: 'appended' } })
  await battleAction({ kind: 'set-painted', painted: true })
  expect(submit).toHaveBeenLastCalledWith(
    'battle-1',
    'player-1',
    4,
    { kind: 'set-painted', painted: true },
    null,
    undefined,
    true,
    undefined,
  )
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

it('lets an agent record a named exempt gain from the battle view after spending the round’s extra CP', async () => {
  const { service, battles, token } = await begun()
  const history = battles.get(token)!
  const fielded = history.log.find(({ command }) => command.kind === 'attach-roster' && command.roster.name === 'Ultramarines')!.command
  if (fielded.kind !== 'attach-roster') throw new Error('Expected the fielded roster')
  const code = { ability: 'Code Chivalric', rule: 'ability:imperial-knights.code-chivalric' }
  fielded.roster.built!.exemptCpGains = [{ ...code, cpInstead: 2 }]
  const seq = history.log.at(-1)!.seq
  await service.submit(token, ANNA, seq, { kind: 'adjust-cp', delta: 1 })

  const screen = await service.screen(token, ANNA)
  const state = reduceBattle([ANNA, BEN], history.log)
  seatedBattle.mockResolvedValueOnce({ screen, state })
  submit.mockImplementation((...args: Parameters<typeof service.submit>) => service.submit(...args))
  try {
    const read = await call(ANNA, 'get_my_battle', { token })
    const player = read.result.structuredContent.battle.view.players.find(({ id }: { id: string }) => id === ANNA)
    expect(player).toMatchObject({ canGainCp: false, exemptCpGains: [{ ...code, amounts: [1, 2] }] })
    const gain = { kind: 'adjust-cp', exempt: true, delta: player.exemptCpGains[0].amounts[1], exemptClaim: code }
    const write = await call(ANNA, 'submit_battle_action', { token, expectedSeq: seq + 1, command: gain })
    expect(write.result.structuredContent.result.outcome).toBe('appended')
    expect(history.log.at(-1)?.command).toEqual(gain)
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
  submit.mockResolvedValueOnce({ screen: begunScreen(), result: { outcome: 'appended', seq: 5 }, battleId: 'battle-id' })
  await battleAction({ kind: 'set-painted', painted: true })
  expect(capture.mock.calls.map(([, event, { battle_id }]) => [event, battle_id])).toEqual([['battle_command_submitted', 'battle-id']])
})

it('keeps the internal battle id out of an agent’s battle action answer', async () => {
  submit.mockResolvedValueOnce({ screen: begunScreen(), result: { outcome: 'appended', seq: 5 }, battleId: 'battle-id' })
  const response = await battleAction({ kind: 'set-painted', painted: true })
  expect(response.result.structuredContent).not.toHaveProperty('battleId')
})

it('reports a battle an agent’s command finished, with its battle and why', async () => {
  submit.mockResolvedValueOnce({
    screen: begunScreen(),
    result: { outcome: 'appended', seq: 5 },
    battleId: 'battle-id',
    finished: 'completed',
  })
  await battleAction({ kind: 'advance' })
  // The battle's own properties come from its screen, which battle telemetry covers; this checks what the agent adds.
  expect(capture).toHaveBeenLastCalledWith(
    'player-1',
    'battle_finished',
    expect.objectContaining({ battle_id: 'battle-id', reason: 'completed', delivery: 'direct', via: 'agent' }),
  )
})

/** The setup the host saved before an agent changes it. */
const savedSetup = (twistId: string | null = null): [string, Command] => [
  ALICE,
  { kind: 'configure-battle', limit: 2000, missionPackId: 'chapter-approved', terrainLayoutId: null, twistId, clockLimitMinutes: null },
]

it('changes only the battle settings an agent names', async () => {
  seated(ALICE, [savedSetup()])
  submit.mockResolvedValueOnce({ screen: begunScreen(), result: { outcome: 'appended' } })
  await battleAction({ kind: 'configure-battle', missionPackId: 'pariah-nexus' })
  expect(submit.mock.lastCall?.[3]).toMatchObject({ limit: 2000, missionPackId: 'pariah-nexus' })
})

it('drops a twist when an agent changes the mission pack, as the setup page does', async () => {
  seated(ALICE, [savedSetup('fog')])
  submit.mockResolvedValueOnce({ screen: begunScreen(), result: { outcome: 'appended' } })
  await battleAction({ kind: 'configure-battle', missionPackId: 'pariah-nexus' })
  expect(submit.mock.lastCall?.[3]).toMatchObject({ missionPackId: 'pariah-nexus', twistId: null })
})

it('clears the pack and layout when an agent switches a battle to manual tracking', async () => {
  seated(ALICE, [savedSetup(), [ALICE, { kind: 'set-battlefield', patternId: 'pattern-1', terrainLayoutId: 'layout-1' }]])
  submit.mockResolvedValueOnce({ screen: begunScreen(), result: { outcome: 'appended' } })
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
  submit.mockResolvedValueOnce({ screen: begunScreen(), result: { outcome: 'appended' } })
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

it('has an agent begin a battle missing an army by hand, then says what still keeps its missions from being dealt', async () => {
  // Rules are loaded, whose own checks a battle begun by hand waits for.
  rules.value = { primaries: [], secondaries: [], deployments: [], terrainLayouts: [], missions: new Map() }
  const first: [string, Command] = [ALICE, { kind: 'set-first-turn', firstPlayerId: BOB }]
  seated(ALICE, [[ALICE, roster('Ultramarines')], first])
  const { begin } = (await call(ALICE, 'get_my_battle', { token: 'battle-1' })).result.structuredContent.next
  expect(begin).toEqual({ send: { kind: 'begin-battle', firstPlayerId: BOB, missions: 'later' }, refusal: null, scoring: 'by-hand' })

  seated(ALICE, [[ALICE, roster('Ultramarines')], first, [ALICE, begin.send]])
  const { next } = (await call(ALICE, 'get_my_battle', { token: 'battle-1' })).result.structuredContent
  const waiting = (next.setup.steps as { step: string; done: boolean }[]).filter(({ done }) => !done).map(({ step }) => step)
  expect([next.stage, next.scoring, waiting]).toEqual([
    'playing',
    'by-hand',
    ['Format', 'Armies', 'Battlefield', 'Defender', 'Secondaries'],
  ])
  expect(next.setup.mayDeal).toBe(false)
})

it('has an agent begin a battle set to manual with an army missing, which stays by hand with nothing to deal', async () => {
  rules.value = { primaries: [], secondaries: [], deployments: [], terrainLayouts: [], missions: new Map() }
  const setup: [string, Command][] = [
    [
      ALICE,
      {
        kind: 'configure-battle',
        limit: 2000,
        missionPackId: null,
        terrainLayoutId: null,
        twistId: null,
        clockLimitMinutes: null,
        manual: true,
      },
    ],
    [ALICE, roster('Ultramarines')],
    [ALICE, { kind: 'set-first-turn', firstPlayerId: BOB }],
  ]
  seated(ALICE, setup)
  const { begin } = (await call(ALICE, 'get_my_battle', { token: 'battle-1' })).result.structuredContent.next
  expect(begin).toEqual({ send: { kind: 'begin-battle', firstPlayerId: BOB, missions: 'later' }, refusal: null, scoring: 'by-hand' })

  seated(ALICE, [...setup, [ALICE, begin.send]])
  const { next } = (await call(ALICE, 'get_my_battle', { token: 'battle-1' })).result.structuredContent
  // Setup lists what a battle still waits for before its missions are dealt, and this one never deals any.
  expect([next.stage, next.scoring, next.setup]).toEqual(['playing', 'by-hand', undefined])
})

it('deals both sides’ missions only when an agent asks for it, in one command', async () => {
  const card = (key: string) => ({ key, name: key, awards: [] })
  const deck = [card('assassination'), card('bring-it-down')]
  rules.value = { primaries: [card('take-and-hold')], secondaries: deck, deployments: [], terrainLayouts: [] }
  const state = reduceBattle(
    PLAYERS,
    log(
      [
        ALICE,
        {
          kind: 'configure-battle',
          limit: 2000,
          missionPackId: 'chapter-approved',
          terrainLayoutId: null,
          twistId: null,
          sizeFromSides: true,
          clockLimitMinutes: null,
        },
      ],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE, missions: 'later' }],
      [ALICE, roster('Ultramarines')],
      [BOB, roster('Death Guard')],
    ),
  )
  const mission = { id: 'take-and-hold', name: 'Take and Hold', deploymentIds: [] }
  const view = battleView({ token: 'battle-1' }, NAMES, state, ALICE, null, { missions: [mission, mission] })
  seatedBattle.mockResolvedValue({ screen: { kind: 'battle', view, missions: [] }, state })
  const { next } = (await call(ALICE, 'get_my_battle', { token: 'battle-1' })).result.structuredContent
  const waiting = (next.setup.steps as { step: string; done: boolean }[]).filter(({ done }) => !done).map(({ step }) => step)
  expect([next.setup.mayDeal, waiting, next.setup.secondaryOptions.map((option: { key: string }) => option.key)]).toEqual([
    true,
    ['Battlefield', 'Defender'],
    ['assassination', 'bring-it-down'],
  ])

  submit.mockResolvedValue({ screen: begunScreen(), result: { outcome: 'appended' } })
  const sent = async (command: object) => {
    await battleAction(command)
    return submit.mock.lastCall?.[3]
  }
  const cards = { stratagems: [], secondaries: [], secondaryDeck: deck, primary: card('take-and-hold'), secondaryMode: 'tactical' }
  expect(await sent({ kind: 'deal-missions' })).toEqual({ kind: 'set-prep', playerId: ALICE, ...cards, deals: { playerId: BOB, ...cards } })
  expect(await sent({ kind: 'set-secondaries', mode: 'tactical', playerId: BOB })).toMatchObject({ playerId: BOB, primary: null })
  const configured = await sent({ kind: 'configure-battle', twistId: 'fog' })
  expect(configured).toMatchObject({ missionPackId: 'chapter-approved', twistId: 'fog' })
  expect(configured).not.toHaveProperty('manual')
  seatedBattle.mockReset()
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

/** The VS Data summaries of the base rules version, as a snapshot materializes a release holding `records`. */
function servedSummaries(records: Parameters<typeof vsDataReleaseFiles>[0]) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'battle-tools-'))
  directories.push(directory)
  const base = composition.editions.filter((entry) => 'base' in entry && entry.base)
  writeFiles(directory, [['composition.json', JSON.stringify({ ...composition, editions: base })]])
  const unpacked = path.join(directory, 'release')
  writeFiles(unpacked, vsDataReleaseFiles(records, base[0]!.edition.name))
  const edition = checkVsDataRelease(
    unpacked,
    base.map((entry) => entry.edition),
  )
  fs.mkdirSync(path.join(directory, 'summaries'))
  compactVsDataRelease(unpacked, path.join(directory, 'summaries', `${edition}.json`))
  return completeSteps(vsDataSummariesSteps(directory, []))
}

// An agent reads its own alerts as its battle screen shows them, each naming the VS Data record of its summary, from the
// battle read and the answer to a recorded command alike; the opponent's alerts stay theirs.
it('names the VS Data record of each of the seat’s own alerts in both battle tools', async () => {
  summaries.value = servedSummaries([
    { kind: 'core-ability', id: 'deadly-demise', name: 'Deadly Demise', aliases: [], summary: 'Hurts units nearby when destroyed.' },
  ])
  const alert: RosterReminder = {
    key: 'core:deadly-demise-d3',
    ability: 'Deadly Demise D3',
    description: '',
    timings: [{ moment: 'turn-start', phase: null, turn: 'your-turn' }],
  }
  const withAlert = (name: string): Command => ({ kind: 'attach-roster', roster: { name, text: '1 Rhino', reminders: [alert] } })
  const state = reduceBattle(
    PLAYERS,
    log([ALICE, withAlert('Ultramarines')], [BOB, withAlert('Death Guard')], [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }]),
  )
  const screen = () => ({ kind: 'battle', view: battleView({ token: 'battle-1' }, NAMES, state, ALICE), missions: [] })
  seatedBattle.mockResolvedValueOnce({ screen: screen(), state })
  submit.mockResolvedValueOnce({ result: { outcome: 'appended' }, screen: screen() })
  type Seat = { id: string; roster: { reminders?: { ruleSummary: { record?: object } | null }[] } }
  const alerts = (players: Seat[]) =>
    players.map(({ id, roster: army }) => [id, army.reminders?.map(({ ruleSummary }) => ruleSummary?.record)])
  const read = (await call(ALICE, 'get_my_battle', { token: 'battle-1' })).result.structuredContent.battle.view.players
  const recorded = (await battleAction({ kind: 'set-painted', painted: true })).result.structuredContent.screen.view.players
  const expected = [
    [ALICE, [{ kind: 'core-ability', id: 'deadly-demise' }]],
    [BOB, undefined],
  ]
  expect({ read: alerts(read), recorded: alerts(recorded) }).toEqual({ read: expected, recorded: expected })
})
