import { eq } from 'drizzle-orm'
import { expect, it } from 'vitest'
import { ALICE, BOB } from '../core/battle.fixtures'
import { NOTICE_RETENTION_MS, NOTICES_PER_USER } from '../core/notificationConfig'
import { battles, eventBattles, groupBattles, groups, hiddenListGames, notices } from '../db/schema'
import { freshDatabase } from '../db/testDatabase'
import { ProductOperator } from './productOperator'

const NOW = Date.UTC(2026, 9, 1)

it.skipIf(!process.env.DATABASE_URL)('drops a player’s expired notices when they read them, and nobody else’s', async () => {
  const local = await freshDatabase()
  try {
    const { database } = local
    const operator = new ProductOperator(database)
    const notice = JSON.stringify({ kind: 'friend-accepted', actorId: BOB })
    const expired = BigInt(NOW - NOTICE_RETENTION_MS - 1)
    const store = (userId: string, times: bigint[]) => database.insert(notices).values(times.map((at) => ({ userId, notice, at })))
    const kept = async (userId: string) => (await database.select().from(notices).where(eq(notices.userId, userId))).length
    // One past the retention and one more than a player keeps, so both limits have something to drop.
    await store(ALICE, [expired, ...Array.from({ length: NOTICES_PER_USER + 1 }, (_, index) => BigInt(NOW - index))])
    await store(BOB, [expired])

    const read = await operator.noticesByUser(ALICE, NOW)
    expect(read.map((row) => row.at)).toEqual(Array.from({ length: NOTICES_PER_USER }, (_, index) => NOW - index))
    expect([await kept(ALICE), await kept(BOB)]).toEqual([NOTICES_PER_USER, 1])
    expect(await operator.noticesByUser(ALICE, NOW)).toEqual(read)
  } finally {
    await local.close()
  }
})

it.skipIf(!process.env.DATABASE_URL)('counts each of a group’s battles once, tagged for it or started by its games', async () => {
  const local = await freshDatabase()
  try {
    const { database } = local
    const at = BigInt(NOW)
    for (const id of ['busy', 'quiet'])
      await database
        .insert(groups)
        .values({ id, token: id, ownerId: ALICE, name: id, description: '', visibility: 'public', admission: 'automatic', createdAt: at })
    await database.insert(hiddenListGames).values({ eventId: 'game', groupId: 'busy', creatorId: ALICE, createdAt: at })
    await database
      .insert(battles)
      .values(['tagged', 'started', 'both'].map((id, index) => ({ id, token: id, createdAt: BigInt(NOW + index) })))
    await database.insert(groupBattles).values(['tagged', 'both'].map((battleId) => ({ battleId, groupId: 'busy' })))
    await database.insert(eventBattles).values(['started', 'both'].map((battleId) => ({ battleId, eventId: 'game' })))

    const listed = await new ProductOperator(database).groupsVisibleTo(null, 100)
    expect(Object.fromEntries(listed.map((row) => [row.group.id, [row.battleCount, row.lastBattleAt]]))).toEqual({
      busy: [3, NOW + 2],
      quiet: [0, null],
    })
  } finally {
    await local.close()
  }
})
