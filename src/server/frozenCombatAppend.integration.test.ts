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
        [creatorId, fielded('First', 350)],
        [opponentId, fielded('Enemy', 350)],
        // The opener's list replaced, as its own seat or its referee replaces it.
        [creatorId, fielded('Replacement', 350)],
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
    await send(creatorId, 0, fielded('First', 350))
    await send(creatorId, 1, fielded('Corrected', 350))
    // Fielded offline before the correction, it lands after it, beside both of the opener's freezes.
    expect((await send(opponentId, 2, fielded('Enemy', 350), { recordedAt: offlineAt })).result.outcome).toBe('appended')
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
      await operator.submit({ battleId, userId: creatorId, expectedSeq: 0, command: fielded('Frozen', 390), now: Date.now() })
      await operator.submit({ battleId, userId: opponentId, expectedSeq: 1, command: unfrozen('Bare'), now: Date.now() })
      expect(await operator.storeCombatFreeze(battleId, 2, frozenOf(300))).toBe('stored')
      // A third freeze, in the log this time, would take the two past the battle's 1,024 KB with the cached one.
      await operator.submit({ battleId, userId: creatorId, expectedSeq: 2, command: fielded('Replacement', 390), now: Date.now() })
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
      const [byCreator, byBattle, byCommand] = [await cached(), await cached(), await cached()]
      await byCreator.operator.deleteBattle(byCreator.battleId, byCreator.creatorId)
      // As the database's own foreign keys hold it, whichever path deletes the rows: an account's deletion takes its
      // commands, and a battle's every row of it.
      await fresh.database.execute(sql`DELETE FROM battles WHERE id = ${byBattle.battleId}`)
      await fresh.database.execute(sql`DELETE FROM commands WHERE battle_id = ${byCommand.battleId}`)
      expect(
        await Promise.all([byCreator, byBattle, byCommand].map(({ operator, battleId }) => operator.combatFreeze(battleId, 1))),
      ).toEqual([null, null, null])
    })

    it('puts off a pending freeze until a day has passed since the first time, then refuses it for good', async () => {
      const { operator, battleId, creatorId } = await battle()
      await operator.submit({ battleId, userId: creatorId, expectedSeq: 0, command: unfrozen('Bare'), now: Date.now() })
      const hour = 60 * 60 * 1000
      const at = Date.now()
      const status = async () => (await operator.combatFreeze(battleId, 1))?.status
      expect([
        await operator.deferCombatFreeze(battleId, 1, at),
        await operator.deferCombatFreeze(battleId, 1, at + 23 * hour),
        await status(),
        await operator.deferCombatFreeze(battleId, 1, at + 24 * hour),
        await status(),
        await operator.deferCombatFreeze(battleId, 1, at + 25 * hour),
      ]).toEqual(['deferred', 'deferred', 'pending', 'refused', 'refused', 'skipped'])
    })

    it('pages a battle’s pending freezes in key order in the database, leaving out a stored one', async () => {
      const { operator, battleId, creatorId, opponentId } = await battle()
      for (const [seq, by] of [creatorId, opponentId, creatorId].entries())
        await operator.submit({ battleId, userId: by, expectedSeq: seq, command: unfrozen(`Bare ${seq}`), now: Date.now() })
      await operator.storeCombatFreeze(battleId, 2, frozenOf(10))
      const keys = (rows: { rosterSeq: number }[]) => rows.map((row) => row.rosterSeq)
      expect([
        keys(await operator.pendingCombatFreezes({ battleId })),
        keys(await operator.pendingCombatFreezes({ battleId, limit: 1 })),
      ]).toEqual([[1, 3], [1]])
    })
  })
})
