import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { freshDatabase } from '../db/testDatabase'
import { sealedEventEntries, sealedEvents, tournamentAdmins, tournaments } from '../db/schema'
import type { Signals } from './product/runtime'
import { ProductOperator } from './productOperator'

describe.skipIf(!process.env.DATABASE_URL)('account deletion', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  it('signals sealed event entry removal', async () => {
    const published: Signals[] = []
    const operator = new ProductOperator(fresh.database, (signals) => published.push(signals))
    const [ownerId, entrantId, groupToken, eventId, eventToken] = Array.from({ length: 5 }, () => randomUUID()) as [
      string,
      string,
      string,
      string,
      string,
    ]
    const now = Date.now()
    const terms = { name: 'Deletion signal proof', description: '', visibility: 'private', admission: 'automatic' }
    await operator.groupCommand({ op: 'create', id: randomUUID(), token: groupToken, ownerId, ...terms, now }, z.unknown())
    await operator.groupCommand({ op: 'join', token: groupToken, userId: entrantId, now }, z.unknown())
    await operator.sealedEventCommand(
      { op: 'create-hidden-list-game', eventId, eventToken, ownerId, groupToken, format: '1v1', rosterLimit: 2000, now },
      z.null(),
    )
    await fresh.database.insert(sealedEventEntries).values({
      key: JSON.stringify([eventId, entrantId]),
      eventId,
      userId: entrantId,
      status: 'accepted',
      joinedAt: BigInt(now),
    })
    expect((await operator.sealedEventByToken(eventToken))?.entries).toMatchObject([{ userId: entrantId }])
    published.length = 0

    await operator.deleteUserData(entrantId)
    expect({
      public: published.some((signals) => signals.public.has('sealed-events')),
      owner: published.some((signals) => signals.users.get(ownerId)?.has('sealed-events')),
      entries: (await operator.sealedEventByToken(eventToken))?.entries,
    }).toEqual({ public: true, owner: true, entries: [] })
  })

  it('clears the tournaments an account ran or helped run', async () => {
    const operator = new ProductOperator(fresh.database)
    const [userId, other] = [randomUUID(), randomUUID()]
    const at = BigInt(Date.now())
    const terms = { name: 'Old event', description: '', visibility: 'private', admission: 'automatic', createdAt: at }
    const [own, helped] = [randomUUID(), randomUUID()]
    for (const [id, ownerId] of [
      [own, userId],
      [helped, other],
    ] as const) {
      await fresh.database.insert(sealedEvents).values({ id, token: id, createdAt: at })
      await fresh.database.insert(tournaments).values({ ...terms, id, token: id, eventId: id, ownerId })
    }
    for (const [tournamentId, adminId] of [
      [own, other],
      [helped, userId],
    ] as const)
      await fresh.database
        .insert(tournamentAdmins)
        .values({ key: JSON.stringify([tournamentId, adminId]), tournamentId, userId: adminId, addedAt: at })

    await operator.deleteUserData(userId)
    expect((await fresh.database.select().from(tournaments)).map((row) => row.id)).toEqual([helped])
    expect(await fresh.database.select().from(tournamentAdmins)).toEqual([])
    expect((await fresh.database.select().from(sealedEvents)).map((row) => row.id)).not.toContain(own)
  })
})
