import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { freshDatabase } from '../db/testDatabase'
import { ProductOperator } from './productOperator'
import { builtRoster } from '../core/battle.fixtures'
import type { Command } from '../core/battle'

// The append weighs each list's freeze against every freeze its battle's log already holds (`withinBattleFreeze`).
describe.skipIf(!process.env.DATABASE_URL)('frozen armies a battle log holds', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  /** A list fielded with a freeze of about `kb` kilobytes. */
  const fielded = (name: string, kb: number): Command => {
    const command = builtRoster(name, ['Squad']) as Extract<Command, { kind: 'attach-roster' }>
    return { ...command, roster: { ...command.roster, frozenCombat: { table: ['x'.repeat(kb * 1024)], units: {} } } }
  }
  const battle = async () => {
    const operator = new ProductOperator(fresh.database)
    const battleId = randomUUID()
    const creatorId = randomUUID()
    const opponentId = randomUUID()
    await operator.createBattle({ id: battleId, token: randomUUID(), userId: creatorId, opponentIds: [opponentId], now: Date.now() })
    return { operator, battleId, creatorId, opponentId }
  }
  const frozenKept = async (operator: ProductOperator, battleId: string) =>
    (await operator.log(battleId)).map(({ command }) => command.kind === 'attach-roster' && Boolean(command.roster.frozenCombat))

  it('weighs a replacement list against the freeze of the list it replaced, which the log keeps', async () => {
    const { operator, battleId, creatorId, opponentId } = await battle()
    for (const [seq, [by, command]] of (
      [
        [creatorId, fielded('First', 300)],
        [opponentId, fielded('Enemy', 300)],
        // The opener's list replaced, as its own seat or its referee replaces it.
        [creatorId, fielded('Replacement', 300)],
      ] as [string, Command][]
    ).entries())
      expect((await operator.submit({ battleId, userId: by, expectedSeq: seq, command, now: Date.now() })).result.outcome).toBe('appended')
    expect(await frozenKept(operator, battleId)).toEqual([true, true, false])
  })

  it('weighs a list fielded offline against the log it lands on, not the one it was fielded beside', async () => {
    const { operator, battleId, creatorId, opponentId } = await battle()
    const send = (by: string, expectedSeq: number, command: Command, sync?: { recordedAt: number }) =>
      operator.submit({
        battleId,
        userId: by,
        expectedSeq,
        command,
        now: Date.now(),
        ...(sync ? { operationId: randomUUID(), fingerprint: 'a'.repeat(64), recordedAt: sync.recordedAt } : {}),
      })
    const offlineAt = Date.now() - 60_000
    await send(creatorId, 0, fielded('First', 300))
    await send(creatorId, 1, fielded('Corrected', 300))
    // Fielded offline before the correction, it lands after it, beside both of the opener's freezes.
    expect((await send(opponentId, 2, fielded('Enemy', 300), { recordedAt: offlineAt })).result.outcome).toBe('appended')
    expect(await frozenKept(operator, battleId)).toEqual([true, true, false])
  })

  describe('the freeze cache of a list fielded without a freeze', () => {
    /** A list fielded without a freeze, as one past fielding's limits is. */
    const unfrozen = (name: string): Command => {
      const command = builtRoster(name, ['Squad']) as Extract<Command, { kind: 'attach-roster' }>
      const { frozenCombat: _none, ...roster } = command.roster
      return { ...command, roster }
    }
    const frozenOf = (kb: number) => ({ table: ['x'.repeat(kb * 1024)], units: {} })

    it('marks pending, then stores, a freeze only for a list fielded without one, which a list’s own freeze never gives way to', async () => {
      const { operator, battleId, creatorId, opponentId } = await battle()
      const bare = await operator.submit({ battleId, userId: creatorId, expectedSeq: 0, command: unfrozen('Bare'), now: Date.now() })
      const own = await operator.submit({ battleId, userId: opponentId, expectedSeq: 1, command: fielded('Frozen', 10), now: Date.now() })
      const marked = [bare.freezePending ?? false, own.freezePending ?? false, (await operator.combatFreeze(battleId, 1))?.status]
      expect({
        marked,
        bare: await operator.storeCombatFreeze(battleId, 1, frozenOf(10)),
        again: await operator.storeCombatFreeze(battleId, 1, frozenOf(10)),
        frozen: await operator.storeCombatFreeze(battleId, 2, frozenOf(10)),
        none: await operator.storeCombatFreeze(battleId, 3, frozenOf(10)),
        cached: (await operator.combatFreeze(battleId, 1))?.status,
        ownKept: await operator.combatFreeze(battleId, 2),
      }).toEqual({
        marked: [true, false, 'pending'],
        bare: 'stored',
        again: 'skipped',
        frozen: 'skipped',
        none: 'skipped',
        cached: 'stored',
        ownKept: null,
      })
    })

    it('weighs a cached freeze with the log’s, both ways, within the battle’s budget', async () => {
      const { operator, battleId, creatorId, opponentId } = await battle()
      await operator.submit({ battleId, userId: creatorId, expectedSeq: 0, command: fielded('Frozen', 300), now: Date.now() })
      await operator.submit({ battleId, userId: opponentId, expectedSeq: 1, command: unfrozen('Bare'), now: Date.now() })
      expect(await operator.storeCombatFreeze(battleId, 2, frozenOf(300))).toBe('stored')
      // A third freeze, in the log this time, would take the two past the battle's 800 KB with the cached one.
      await operator.submit({ battleId, userId: creatorId, expectedSeq: 2, command: fielded('Replacement', 300), now: Date.now() })
      expect(await frozenKept(operator, battleId)).toEqual([true, false, false])
    })

    it('drops a cached freeze with its battle and with its command, whatever deletes them', async () => {
      const cached = async () => {
        const fieldedBattle = await battle()
        const { operator, battleId, creatorId } = fieldedBattle
        await operator.submit({ battleId, userId: creatorId, expectedSeq: 0, command: unfrozen('Bare'), now: Date.now() })
        expect(await operator.storeCombatFreeze(battleId, 1, frozenOf(10))).toBe('stored')
        return fieldedBattle
      }
      const [byOperator, byBattle, byCommand] = [await cached(), await cached(), await cached()]
      await byOperator.operator.deleteBattleForOperator(byOperator.battleId)
      // As the database's own foreign keys hold it, whichever path deletes the rows: an account's deletion takes its
      // commands, and a battle's every row of it.
      await fresh.database.execute(sql`DELETE FROM battles WHERE id = ${byBattle.battleId}`)
      await fresh.database.execute(sql`DELETE FROM commands WHERE battle_id = ${byCommand.battleId}`)
      expect(
        await Promise.all([byOperator, byBattle, byCommand].map(({ operator, battleId }) => operator.combatFreeze(battleId, 1))),
      ).toEqual([null, null, null])
    })

    it('refuses at start-up, newest first, the cached freezes a battle’s budget no longer holds', async () => {
      const { operator, battleId, creatorId, opponentId } = await battle()
      await operator.submit({ battleId, userId: creatorId, expectedSeq: 0, command: unfrozen('First'), now: Date.now() })
      await operator.submit({ battleId, userId: opponentId, expectedSeq: 1, command: unfrozen('Second'), now: Date.now() })
      expect([
        await operator.storeCombatFreeze(battleId, 1, frozenOf(300)),
        await operator.storeCombatFreeze(battleId, 2, frozenOf(300)),
      ]).toEqual(['stored', 'stored'])
      // A freeze a server that predates the cache appended to the log, counting only the log's 300 KB beside its own.
      const command = fielded('Replacement', 300)
      await fresh.database.execute(
        sql`INSERT INTO commands (key, battle_id, seq, user_id, at, body) VALUES (${JSON.stringify([battleId, 3])}, ${battleId}, 3, ${creatorId}, ${Date.now()}, ${JSON.stringify(command)})`,
      )
      expect(await operator.reconcileCombatFreezes()).toBe(1)
      expect([(await operator.combatFreeze(battleId, 1))?.status, (await operator.combatFreeze(battleId, 2))?.status]).toEqual([
        'stored',
        'refused',
      ])
    })
  })
})
