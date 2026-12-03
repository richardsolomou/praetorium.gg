import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { freshDatabase } from '../db/testDatabase'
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
    const ownerId = randomUUID()
    const entrantId = randomUUID()
    const sealedEventToken = randomUUID()
    await operator.sealedEventCommand(
      {
        op: 'create',
        id: randomUUID(),
        token: sealedEventToken,
        eventId: randomUUID(),
        eventToken: randomUUID(),
        ownerId,
        name: 'Deletion signal proof',
        description: '',
        visibility: 'private',
        admission: 'automatic',
        playerLimit: null,
        format: null,
        rosterLimit: null,
        now: Date.now(),
      },
      z.null(),
    )
    expect(
      await operator.sealedEventCommand(
        { op: 'join', token: sealedEventToken, eventToken: '', userId: entrantId, memberLimit: 128, now: Date.now() },
        z.literal('accepted'),
      ),
    ).toBe('accepted')
    published.length = 0

    await operator.deleteUserData(entrantId)
    expect({
      public: published.some((signals) => signals.public.has('sealed-events')),
      owner: published.some((signals) => signals.users.get(ownerId)?.has('sealed-events')),
      entries: (await operator.sealedEventByToken(sealedEventToken))?.entries,
    }).toEqual({ public: true, owner: true, entries: [] })
  })
})
