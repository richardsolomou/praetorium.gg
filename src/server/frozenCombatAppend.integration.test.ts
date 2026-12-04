import { randomUUID } from 'node:crypto'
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
})
