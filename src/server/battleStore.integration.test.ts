import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { battleSummaries, commands } from '../db/schema'
import { freshDatabase } from '../db/testDatabase'
import { ProductOperator } from './productOperator'
import { attachedRoster, builtRoster } from '../core/battle.fixtures'
import { reduceBattle, type Command } from '../core/battle'
import { savedMissionUnitStatus } from '../core/missionSelections'

describe.skipIf(!process.env.DATABASE_URL)('battle store', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  it('leaves a stored command it can’t read, and fields it doesn’t know, out of a read and of a command’s answer', async () => {
    const operator = new ProductOperator(fresh.database)
    const battleId = randomUUID()
    const token = randomUUID()
    const creatorId = randomUUID()
    await operator.createBattle({ id: battleId, token, userId: creatorId, opponentIds: [randomUUID()], now: Date.now() })
    const note = (expectedSeq: number, text: string) =>
      operator.submit({ battleId, userId: creatorId, expectedSeq, command: { kind: 'add-note', text }, now: Date.now() })
    await operator.submit({ battleId, userId: creatorId, expectedSeq: 0, command: builtRoster('Mine', ['Squad']), now: Date.now() })
    const stored = (seq: number, body: object) =>
      fresh.database
        .update(commands)
        .set({ body: JSON.stringify(body) })
        .where(eq(commands.key, JSON.stringify([battleId, seq])))
    await operator.submit({ battleId, userId: creatorId, expectedSeq: 1, command: { kind: 'set-painted', painted: true }, now: Date.now() })
    await operator.submit({
      battleId,
      userId: creatorId,
      expectedSeq: 2,
      command: { kind: 'set-painted', painted: false },
      now: Date.now(),
    })
    await stored(2, { kind: 'set-painted', painted: 'yes' })
    await stored(3, { kind: 'set-painted', painted: false, unknown: 'field' })
    const kept = [1, 3]
    const read = (await operator.battleByToken(token))!.log
    expect(read.map(({ seq }) => seq)).toEqual(kept)
    expect(read[1]!.command).toEqual({ kind: 'set-painted', painted: false })
    const { result, log } = await note(3, 'refused during setup')
    expect(result.outcome).toBe('refused')
    expect(log).toEqual(read)
  })

  it('serializes mission nominations and restores their original identity after undo', async () => {
    const operator = new ProductOperator(fresh.database)
    const battleId = randomUUID()
    const creatorId = randomUUID()
    const opponentId = randomUUID()
    await operator.createBattle({ id: battleId, token: randomUUID(), userId: creatorId, opponentIds: [opponentId], now: Date.now() })
    const send = (by: string, expectedSeq: number, command: Command) =>
      operator.submit({ battleId, userId: by, expectedSeq, command, now: Date.now() })
    for (const [by, command] of [
      [creatorId, builtRoster('Friendly', ['Squad'])],
      [opponentId, attachedRoster()],
      [
        creatorId,
        {
          kind: 'set-prep',
          primary: { key: 'punishment', name: 'Punishment', selection: 'punishment' },
          secondaries: [],
          stratagems: [],
          secondaryMode: 'fixed',
        },
      ],
      [creatorId, { kind: 'begin-battle', firstPlayerId: creatorId }],
    ] as [string, Command][])
      expect((await send(by, (await operator.battleForOperator(battleId)).log.length, command)).result).toMatchObject({
        outcome: 'appended',
      })
    const nomination: Command = {
      kind: 'select-mission',
      cardKey: 'punishment',
      occurrence: 4,
      selection: { kind: 'punishment', units: [{ playerId: opponentId, rosterSeq: 2, unitKey: 'u0' }], fallback: false, qualified: true },
    }
    expect(
      (await Promise.all([send(creatorId, 4, nomination), send(creatorId, 4, nomination)])).map((answer) => answer.result.outcome).sort(),
    ).toEqual(['appended', 'stale'])
    expect((await send(creatorId, 5, nomination)).result).toMatchObject({ outcome: 'refused', code: 'mission-selection-recorded' })
    expect((await send(creatorId, 5, { kind: 'undo', target: 5 })).result.outcome).toBe('appended')
    expect((await send(creatorId, 6, nomination)).result.outcome).toBe('appended')
    expect((await send(opponentId, 7, { kind: 'set-unit', unitKey: 'u0', destroyed: true })).result.outcome).toBe('appended')
    const history = await operator.battleForOperator(battleId)
    const state = reduceBattle([creatorId, opponentId], history.log)
    expect({
      selections: state.players[0]!.missionSelections.length,
      seq: state.players[0]!.missionSelections[0]!.seq,
      group: state.players[0]!.missionSelections[0]!.units[0]!.memberKeys,
      status: savedMissionUnitStatus(state, state.players[0]!.missionSelections[0]!.units[0]!),
    }).toEqual({ selections: 1, seq: 7, group: ['u0', 'u1'], status: 'battlefield' })
  })

  /** An army attached with real picks, on an earlier version's book. */
  const fielded = (name: string): Command => {
    const command = builtRoster(name, ['Squad'])
    if (command.kind !== 'attach-roster') throw new Error('Expected a roster.')
    return {
      ...command,
      roster: {
        ...command.roster,
        built: { ...command.roster.built!, catalogueId: 'old~proof', picks: [{ entryId: 'squad', models: 5 }] },
      },
    }
  }
  /** A battle its opponent conceded after both sides fielded an army. */
  const conceded = async (operator: ProductOperator) => {
    const battleId = randomUUID()
    const token = randomUUID()
    const creatorId = randomUUID()
    const opponentId = randomUUID()
    await operator.createBattle({ id: battleId, token, userId: creatorId, opponentIds: [opponentId], now: Date.now() })
    for (const [seq, [by, command]] of (
      [
        [creatorId, fielded('Friendly')],
        [opponentId, fielded('Enemy')],
        [creatorId, { kind: 'begin-battle', firstPlayerId: creatorId }],
        [creatorId, { kind: 'end-battle', reason: 'conceded', concededBy: opponentId }],
      ] as [string, Command][]
    ).entries())
      expect((await operator.submit({ battleId, userId: by, expectedSeq: seq, command, now: Date.now() })).result.outcome).toBe('appended')
    return { battleId, token, creatorId, opponentId }
  }
  const reopen = (operator: ProductOperator, battle: { battleId: string; creatorId: string }) =>
    operator.submit({
      battleId: battle.battleId,
      userId: battle.creatorId,
      expectedSeq: 4,
      command: { kind: 'reopen-battle' },
      now: Date.now(),
    })

  it('reads a battle log for discovery only while the public feed still shows the battle played', async () => {
    const operator = new ProductOperator(fresh.database)
    const read = async (battleId: string, viewerId: string | null = null) => {
      const logs = await operator.playedBattlesForOperator([battleId], viewerId)
      // Told from the stored summary alone, the answer is the same.
      expect(await operator.playedRevisionsForOperator([battleId], viewerId)).toEqual(logs.map(({ revision }) => ({ battleId, revision })))
      return logs.length
    }
    const reopened = await conceded(operator)
    expect(await read(reopened.battleId)).toBe(1)
    await reopen(operator, reopened)
    expect(await read(reopened.battleId)).toBe(0)
    const practice = await conceded(operator)
    await operator.registerPracticeOpponent(practice.opponentId)
    expect(await read(practice.battleId)).toBe(0)
    const seated = await conceded(operator)
    expect(await read(seated.battleId, seated.creatorId)).toBe(0)
    // Only its log can say that a battle is finished once another release wrote its summary.
    const older = await conceded(operator)
    await fresh.database.update(battleSummaries).set({ version: -1 }).where(eq(battleSummaries.battleId, older.battleId))
    expect(await operator.playedRevisionsForOperator([older.battleId], null)).toEqual([])
    expect(await operator.playedBattlesForOperator([older.battleId], null)).toHaveLength(1)
  })

  it('drops a battle army summary on reopening or seating a practice opponent, and stores none after either', async () => {
    const operator = new ProductOperator(fresh.database)
    /** A conceded battle, and the summary row of its creator's army, stored. */
    const finished = async () => {
      const { battleId, token, creatorId, opponentId } = await conceded(operator)
      const key = `${token}:${creatorId}`
      const row = {
        key,
        userId: creatorId,
        battleId,
        fingerprint: 'priced',
        catalogueId: 'old~proof',
        points: 0,
        problem: null,
        fielded: [],
      }
      const stored = async () => (await operator.armySummaries([{ key, userId: creatorId }])).length
      await operator.storeArmySummaries([row])
      expect(await stored()).toBe(1)
      return { battleId, creatorId, opponentId, row, stored }
    }
    const reopened = await finished()
    expect((await reopen(operator, reopened)).result.outcome).toBe('appended')
    expect(await reopened.stored()).toBe(0)
    await operator.storeArmySummaries([reopened.row])
    expect(await reopened.stored()).toBe(0)
    const practice = await finished()
    await operator.registerPracticeOpponent(practice.opponentId)
    await operator.storeArmySummaries([practice.row])
    expect(await practice.stored()).toBe(0)
  })

  it('serializes concurrent battle commands and keeps refusal paths read only', async () => {
    const operator = new ProductOperator(fresh.database)
    const battleId = randomUUID()
    const creatorId = randomUUID()
    const opponentId = randomUUID()
    const battleToken = randomUUID()
    const now = Date.now()
    await operator.createBattle({ id: battleId, token: battleToken, userId: creatorId, opponentIds: [opponentId], now })
    expect((await operator.battleByToken(battleToken))?.battle.id).toBe(battleId)
    expect((await operator.productStats([creatorId])).get(creatorId)?.battleCount).toBe(1)
    expect(await operator.shareBattle(creatorId, opponentId)).toBe(true)
    const command = { kind: 'set-setup-step' as const, step: 1 }
    const input = { battleId, userId: creatorId, expectedSeq: 0, command, now }
    const results = await Promise.all([operator.submit(input), operator.submit(input)])
    expect(results.map((one) => one.result.outcome).sort()).toEqual(['appended', 'stale'])
    expect((await operator.battleForOperator(battleId)).log).toHaveLength(1)

    const viewerId = randomUUID()
    const feed = (scope: 'public' | 'friends') => operator.battleFeed({ scope, userId: viewerId, viewerId, limit: 500 })
    expect((await feed('public')).battles.some((row) => row.battle.id === battleId)).toBe(true)
    await operator.requestFriend(creatorId, viewerId, now)
    await operator.acceptFriend(creatorId, viewerId, now)
    expect((await feed('friends')).battles.some((row) => row.battle.id === battleId)).toBe(true)

    const refused = await operator.submit({ ...input, userId: 'outsider', expectedSeq: 1 })
    expect(refused.result).toEqual({ outcome: 'refused', code: 'not-seated', reason: 'you are not in this battle' })

    const externallyRefused = await operator.submit({ ...input, expectedSeq: 1 }, () => ({
      code: 'missing-deployment',
      message: 'choose a deployment',
    }))
    expect(externallyRefused.result).toEqual({ outcome: 'refused', code: 'missing-deployment', reason: 'choose a deployment' })
    expect((await operator.battleForOperator(battleId)).log).toHaveLength(1)
    expect(await operator.deleteBattle(battleId, opponentId)).toBe(false)
    expect(await operator.deleteBattle(battleId, creatorId)).toBe(true)
    expect(await operator.battleByToken(battleToken)).toBeUndefined()
  })

  it('rolls back battle creation when an initial command is refused', async () => {
    const operator = new ProductOperator(fresh.database)
    const battleToken = randomUUID()
    await expect(
      operator.createBattle({
        id: randomUUID(),
        token: battleToken,
        userId: randomUUID(),
        opponentIds: [randomUUID()],
        initialCommands: [{ kind: 'begin-battle', firstPlayerId: randomUUID() }],
        now: Date.now(),
      }),
    ).rejects.toThrow()
    expect(await operator.battleByToken(battleToken)).toBeUndefined()
  })

  it('orders a player feed by activity across cursor pages', async () => {
    const operator = new ProductOperator(fresh.database)
    const userId = randomUUID()
    const ids = [randomUUID(), randomUUID(), randomUUID()]
    const now = Date.now()
    for (const [index, id] of ids.entries()) {
      await operator.createBattle({ id, token: randomUUID(), userId, opponentIds: [randomUUID()], now: now + index })
    }
    await operator.submit({
      battleId: ids[0]!,
      userId,
      expectedSeq: 0,
      command: { kind: 'set-setup-step', step: 1 },
      now: now + 10,
    })
    const first = await operator.battleFeed({ scope: 'user', userId, limit: 2 })
    const second = await operator.battleFeed({ scope: 'user', userId, before: first.nextCursor, limit: 2 })
    expect([...first.battles, ...second.battles].map((row) => row.battle.id)).toEqual([ids[0], ids[2], ids[1]])
    const earliest = await operator.battleFeed({ scope: 'user', userId, order: 'oldest', limit: 2 })
    const latest = await operator.battleFeed({ scope: 'user', userId, order: 'oldest', before: earliest.nextCursor, limit: 2 })
    expect([...earliest.battles, ...latest.battles].map((row) => row.battle.id)).toEqual([ids[1], ids[2], ids[0]])
  })
})
