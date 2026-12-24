import { expect, it } from 'vitest'
import { type Command, reduceBattle } from '../core/battle'
import type { BattleSince } from '../core/battleParts'
import { battleFoldArgs } from '../core/offlineBattle'
import { builtRoster, roster } from '../core/battle.fixtures'
import { answerSince } from './battleAnswer'
import { ANNA, BEN, CARA, DAN, REFEREE, groupTable, refereed } from './referee.fixtures'

/** The battle an organizer referees between `sides`, as each seat sits in it. */
async function seated(sides: [string[], string[]]) {
  const { service, battles } = groupTable()
  const { token } = await service.refereeBattle(REFEREE, { groupToken: 'group', sides, missionPackId: null })
  const history = battles.get(token)!
  const state = reduceBattle(...battleFoldArgs(history.players as never, history.log))
  return {
    seats: state.players.map((player) => [player.id, player.side]),
    format: [state.settings.teamBattle, state.settings.playerCount, state.groupId, state.refereeId],
  }
}

it.each([
  ['solo against a pair', [[ANNA], [BEN, CARA]], 3],
  ['a pair against a solo player', [[ANNA, BEN], [CARA]], 3],
  [
    'doubles',
    [
      [ANNA, BEN],
      [CARA, DAN],
    ],
    4,
  ],
] as const)('seats a team game of %s on its sides, counted for the group', async (_, sides, count) => {
  expect(await seated(sides as unknown as [string[], string[]])).toEqual({
    seats: sides.flatMap((side, index) => side.map((id) => [id, index])),
    format: [true, count, 'group-id', REFEREE],
  })
})

it('lets the referee make each side’s choices between allies in doubles', async () => {
  const { service, battles } = groupTable()
  const { token } = await service.refereeBattle(REFEREE, {
    groupToken: 'group',
    sides: [
      [ANNA, BEN],
      [CARA, DAN],
    ],
    missionPackId: null,
  })
  const opened = await service.screen(token, REFEREE)
  let seq = opened.kind === 'battle' ? opened.view.seq : -1
  const send = async (command: Command) => (await service.submit(token, REFEREE, seq++, command)).result.outcome
  // Each list names its own Warlord and offers two cards, so each pair has both to settle between them.
  const list = (name: string, playerId: string) => {
    const command = builtRoster(name, ['Captain'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster command')
    command.roster.built.units[0]!.warlord = true
    command.roster.built.dispositions = ['reconnaissance', 'take-and-hold']
    return { ...command, playerId }
  }
  const outcomes = [
    await send(list('Anna', ANNA)),
    await send(list('Ben', BEN)),
    await send(list('Cara', CARA)),
    await send(list('Dan', DAN)),
    await send({ kind: 'set-side-warlord', side: 0, playerId: BEN }),
    await send({ kind: 'set-side-warlord', side: 1, playerId: DAN }),
    await send({ kind: 'set-side-disposition', side: 0, disposition: 'take-and-hold' }),
    await send({ kind: 'set-side-disposition', side: 1, disposition: 'take-and-hold' }),
  ]
  const history = battles.get(token)!
  const state = reduceBattle(...battleFoldArgs(history.players as never, history.log))
  expect([outcomes.every((outcome) => outcome === 'appended'), state.sideWarlords, state.sideDispositions]).toEqual([
    true,
    { 0: BEN, 1: DAN },
    { 0: 'take-and-hold', 1: 'take-and-hold' },
  ])
})

it('records the referee’s commands for both armies', async () => {
  const { service, token } = await refereed()
  const opened = await service.screen(token, REFEREE)
  const seq = opened.kind === 'battle' ? opened.view.seq : -1
  await service.submit(token, REFEREE, seq, roster('Ultramarines'))
  await service.submit(token, REFEREE, seq + 1, { ...roster('Death Guard'), playerId: BEN } as Command)
  const screen = await service.screen(token, REFEREE)
  expect(screen.kind === 'battle' && screen.view.players.map((player) => [player.id, player.roster?.name])).toEqual([
    [ANNA, 'Ultramarines'],
    [BEN, 'Death Guard'],
  ])
})

it('refuses a command from someone who neither plays nor referees', async () => {
  const { service, token } = await refereed()
  await expect(service.submit(token, 'member', 2, roster('Ultramarines'))).rejects.toMatchObject({ status: 403 })
})

it('refuses a second referee sent from a page', async () => {
  const { service, token } = await refereed()
  await expect(service.submit(token, ANNA, 2, { kind: 'appoint-referee', refereeId: 'member' })).rejects.toMatchObject({ status: 403 })
})

it('keeps every player’s alerts and unit notes from the referee', async () => {
  const { service, battles, token } = await refereed()
  const annotated = (by: string) => {
    const command = builtRoster(`${by} list`, ['Intercessors'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster command')
    command.roster.built.units[0]!.note = `${by} secret note`
    command.roster.reminders = [{ key: `faction:${by}`, ability: `${by} secret alert`, description: '', timings: [] }]
    command.roster.remindersEnabled = true
    return { ...command, ...(by === BEN ? { playerId: BEN } : {}) }
  }
  const { log } = battles.get(token)!
  log.push({ seq: log.length + 1, by: ANNA, at: 0, command: annotated(ANNA) })
  log.push({ seq: log.length + 1, by: ANNA, at: 0, command: annotated(BEN) })
  const [screen, { workspace }] = await Promise.all([service.screen(token, REFEREE), service.battleWorkspace(token, REFEREE)])
  expect(JSON.stringify([screen, workspace])).not.toMatch(/secret/)
})

it('keeps a player’s alerts, unit notes and freeze out of every answer to a page that sends what it holds', async () => {
  const { service, token } = await refereed()
  /** Anna's list, each thing only she may read, and the freeze nobody is sent, holding the word `secret`. */
  const privateList = (name: string) => {
    const command = builtRoster(name, ['Intercessors'], { models: 5 }) as Extract<Command, { kind: 'attach-roster' }>
    command.roster.built!.units[0]!.note = `secret note of ${name}`
    command.roster.reminders = [{ key: 'faction:anna', ability: `secret alert of ${name}`, description: '', timings: [] }]
    command.roster.remindersEnabled = true
    command.roster.frozenCombat = { table: [], units: { u0: '{"secret":"freeze"}' } }
    return command
  }
  const seqOf = async () => {
    const screen = await service.screen(token, REFEREE)
    return screen.kind === 'battle' ? screen.view.seq : -1
  }
  const send = async (by: string, command: Command) => {
    const answer = await service.submitWithWorkspace(token, by, await seqOf(), command)
    expect(answer.result).toMatchObject({ outcome: 'appended' })
    return answer
  }
  await send(ANNA, privateList('Ultramarines'))
  await send(BEN, builtRoster('Death Guard', ['Plague Marines']))
  await send(REFEREE, { kind: 'begin-battle', firstPlayerId: ANNA })

  const read = async (reader: string | null, since: BattleSince) => {
    const { screen, workspace } = await service.openedBattle(token, reader, null, { log: Boolean(since.log) })
    if (screen.kind === 'unavailable') throw new Error('the battle can be watched')
    return answerSince(since, screen, workspace)
  }
  const readers = [ANNA, BEN, REFEREE, 'stranger', null]
  const first = new Map(await Promise.all(readers.map(async (reader) => [reader, await read(reader, { v: 1, log: true })] as const)))
  const heldBy = (reader: string | null): BattleSince => ({ log: true, ...first.get(reader)!.marks! })

  // A loss resends the unit that carries the note; a corrected list resends the army, and its entry in the log.
  const wounded = await send(ANNA, { kind: 'wound-unit', unitKey: 'u0', delta: -1 })
  const afterLoss = new Map(await Promise.all(readers.map(async (reader) => [reader, await read(reader, heldBy(reader))] as const)))
  await send(ANNA, privateList('Corrected'))
  const afterList = new Map(await Promise.all(readers.map(async (reader) => [reader, await read(reader, heldBy(reader))] as const)))
  const scored = await send(REFEREE, { kind: 'adjust-cp', delta: 1, playerId: ANNA })

  const answers = (reader: string | null) => [first, afterLoss, afterList].map((round) => round.get(reader)!)
  // Her own page does get them, in the parts and in the log, so their absence below says something.
  expect(JSON.stringify(first.get(ANNA)!.workspace?.log)).toContain('secret note of Ultramarines')
  expect(JSON.stringify(afterLoss.get(ANNA)!.changes?.parts)).toContain('secret note of Ultramarines')
  expect(JSON.stringify([wounded.screen, afterList.get(ANNA)])).toContain('secret alert of Corrected')
  for (const reader of [BEN, REFEREE, 'stranger', null]) expect(JSON.stringify(answers(reader))).not.toContain('secret')
  expect(JSON.stringify(answerSince(heldBy(REFEREE), scored.screen, scored.workspace))).not.toContain('secret')
  expect(JSON.stringify(answers(ANNA))).not.toContain('frozenCombat')
  expect(afterLoss.get(BEN)!.changes).toMatchObject({
    log: { entries: [{ command: { kind: 'wound-unit' } }] },
    copy: { serverSeq: wounded.screen.view.seq },
  })

  // Someone who only watches asks for the log and gets none of it.
  for (const answer of [...answers('stranger'), ...answers(null)]) {
    expect(answer.workspace).toBeUndefined()
    expect(answer.marks?.log).toBeUndefined()
    expect(answer.changes).not.toHaveProperty('log')
    expect(answer.changes).not.toHaveProperty('copy')
  }
})

it('gives the referee the mission of the side they act from, so setup can finish', async () => {
  const { service, token } = await refereed()
  const opened = await service.screen(token, REFEREE)
  const seq = opened.kind === 'battle' ? opened.view.seq : -1
  await service.submit(token, REFEREE, seq, builtRoster('Ultramarines', ['Intercessors']))
  await service.submit(token, REFEREE, seq + 1, { ...builtRoster('Death Guard', ['Plague Marines']), playerId: BEN } as Command)
  const mission = { id: 'take-and-hold', name: 'Take and Hold', packId: null }
  const rules = { missions: new Map([['reconnaissance|reconnaissance', mission]]) } as never
  const screen = await service.screen(token, REFEREE, rules)
  expect(screen.kind === 'battle' && screen.mission?.id).toBe('take-and-hold')
})

it('lets the referee begin the battle', async () => {
  const { service, token } = await refereed()
  const opened = await service.screen(token, REFEREE)
  const seq = opened.kind === 'battle' ? opened.view.seq : -1
  await service.submit(token, REFEREE, seq, builtRoster('Ultramarines', ['Intercessors']))
  await service.submit(token, REFEREE, seq + 1, { ...builtRoster('Death Guard', ['Plague Marines']), playerId: BEN } as Command)
  const { result } = await service.submit(token, REFEREE, seq + 2, { kind: 'begin-battle', firstPlayerId: BEN })
  expect(result.outcome).toBe('appended')
})
