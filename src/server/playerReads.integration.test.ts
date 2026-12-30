import { eq } from 'drizzle-orm'
import { expect, it } from 'vitest'
import { ALICE, BOB, CAROL } from '../core/battle.fixtures'
import { NOTICE_RETENTION_MS, NOTICES_PER_USER } from '../core/notificationConfig'
import {
  battleDrafts,
  battles,
  battleUsers,
  eventBattles,
  groupBattles,
  groupMembers,
  groups,
  hiddenListGames,
  notices,
  sealedEvents,
} from '../db/schema'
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
    // Alice has one more than a player keeps, and Carol one past the retention, so each limit alone has something to drop.
    await store(
      ALICE,
      Array.from({ length: NOTICES_PER_USER + 1 }, (_, index) => BigInt(NOW - index)),
    )
    await store(BOB, [expired])
    await store(CAROL, [BigInt(NOW), expired])

    const read = await operator.noticesByUser(ALICE, NOW)
    expect(read.map((row) => row.at)).toEqual(Array.from({ length: NOTICES_PER_USER }, (_, index) => NOW - index))
    expect([await kept(ALICE), await kept(BOB)]).toEqual([NOTICES_PER_USER, 1])
    expect(await operator.noticesByUser(ALICE, NOW)).toEqual(read)
    expect((await operator.noticesByUser(CAROL, NOW)).map((row) => row.at)).toEqual([NOW])
    expect([await kept(CAROL), await kept(BOB)]).toEqual([1, 1])
  } finally {
    await local.close()
  }
})

it.skipIf(!process.env.DATABASE_URL)('deletes only the player’s own notices, and only the ones named', async () => {
  const local = await freshDatabase()
  try {
    const { database } = local
    const operator = new ProductOperator(database)
    const notice = JSON.stringify({ kind: 'friend-accepted', actorId: CAROL })
    const rows = await database
      .insert(notices)
      .values([ALICE, ALICE, BOB].map((userId) => ({ userId, notice, at: BigInt(NOW) })))
      .returning({ id: notices.id })
    const [named, other, bobs] = rows.map(({ id }) => String(id))
    expect(await operator.deleteNotices(ALICE, [named!, named!, bobs!, 'not-an-id'])).toBe(1)
    const left = async (userId: string) => (await operator.noticesByUser(userId, NOW)).map((row) => row.id)
    expect([await left(ALICE), await left(BOB)]).toEqual([[other], [bobs]])
    // Only the id outlives it, for a phone to dismiss its push.
    expect([await operator.deletedNoticeIds(ALICE, NOW), await operator.deletedNoticeIds(BOB, NOW)]).toEqual([[named], []])
    const [stored] = await database
      .select()
      .from(notices)
      .where(eq(notices.id, BigInt(named!)))
    expect(stored!.notice).not.toContain(CAROL)
  } finally {
    await local.close()
  }
})

it.skipIf(!process.env.DATABASE_URL)('counts each of a group’s battles once, tagged for it or started by its games', async () => {
  const local = await freshDatabase()
  try {
    const { database } = local
    const at = BigInt(NOW)
    for (const id of ['busy', 'quiet']) {
      await database
        .insert(groups)
        .values({ id, token: id, ownerId: ALICE, name: id, description: '', visibility: 'private', admission: 'automatic', createdAt: at })
      await database
        .insert(groupMembers)
        .values({ key: JSON.stringify([id, ALICE]), groupId: id, userId: ALICE, status: 'accepted', role: 'member', joinedAt: at })
    }
    await database.insert(hiddenListGames).values({ eventId: 'game', groupId: 'busy', creatorId: ALICE, createdAt: at })
    await database
      .insert(battles)
      .values(['tagged', 'started', 'both'].map((id, index) => ({ id, token: id, createdAt: BigInt(NOW + index) })))
    await database.insert(groupBattles).values(['tagged', 'both'].map((battleId) => ({ battleId, groupId: 'busy' })))
    await database.insert(eventBattles).values(['started', 'both'].map((battleId) => ({ battleId, eventId: 'game' })))

    const listed = await new ProductOperator(database).groupsVisibleTo(ALICE, 100)
    expect(Object.fromEntries(listed.map((row) => [row.group.id, [row.battleCount, row.lastBattleAt]]))).toEqual({
      busy: [3, NOW + 2],
      quiet: [0, null],
    })
  } finally {
    await local.close()
  }
})

it.skipIf(!process.env.DATABASE_URL)('leaves out a notice whose battle, game or group is gone, or whose kind is retired', async () => {
  const local = await freshDatabase()
  try {
    const { database } = local
    const at = BigInt(NOW)
    const terms = { ownerId: BOB, name: '', description: '', visibility: 'public', admission: 'automatic', createdAt: at }
    await database.insert(battles).values({ id: 'battle', token: 'battle', createdAt: at })
    await database.insert(groups).values({ ...terms, id: 'group', token: 'group' })
    // The last event outlived whatever hosted it, so nothing is left to open.
    await database.insert(sealedEvents).values(['game', 'unhosted'].map((id) => ({ id, token: id, createdAt: at })))
    await database.insert(hiddenListGames).values({ eventId: 'game', groupId: 'group', creatorId: BOB, createdAt: at })
    const battle = (battleToken: string) => ({ kind: 'battle-created', battleToken, sealedEvent: false })
    const event = (sealedEventToken: string) => ({ kind: 'sealed-event-revealed', sealedEventToken })
    const group = (groupToken: string) => ({ kind: 'group-member-accepted', groupToken })
    const live = [battle('battle'), event('game'), group('group')]
    const gone = [battle('gone'), event('gone'), event('unhosted'), group('gone')]
    const retired = [{ kind: 'sealed-event-round-paired', sealedEventToken: 'game', round: 1 }]
    await database.insert(notices).values(
      [...live, ...gone, ...retired].map((notice, index) => ({
        userId: ALICE,
        notice: JSON.stringify({ ...notice, actorId: BOB }),
        at: at - BigInt(index),
      })),
    )

    expect(await new ProductOperator(database).noticesByUser(ALICE, NOW)).toMatchObject(live)
  } finally {
    await local.close()
  }
})

it.skipIf(!process.env.DATABASE_URL)('counts a battle as started only once it is more than a draft', async () => {
  const local = await freshDatabase()
  try {
    const { database } = local
    const at = BigInt(NOW)
    const operator = new ProductOperator(database)
    const seat = async (battleId: string) => {
      await database.insert(battles).values({ id: battleId, token: battleId, createdAt: at })
      await database.insert(battleUsers).values({ key: JSON.stringify([battleId, ALICE]), battleId, userId: ALICE, side: 0, joinedAt: at })
    }
    await seat('draft')
    await database.insert(battleDrafts).values({ battleId: 'draft', userId: ALICE })
    expect((await operator.onboardingProgress(ALICE)).completedTasks).toEqual([])
    await seat('begun')
    expect((await operator.onboardingProgress(ALICE)).completedTasks).toEqual(['battle'])
  } finally {
    await local.close()
  }
})
