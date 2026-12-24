import { sql } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { freshDatabase } from '../db/testDatabase'
import { inTransaction, type Context } from './product/runtime'
import { touchBattle } from './product/procedures'
import { ProductOperator } from './productOperator'

const spans = vi.hoisted(() => new Map<string, Record<string, unknown>>())
vi.mock('./serverTelemetry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./serverTelemetry')>()),
  withServerSpan: (name: string, work: (describe: (attributes: object) => void) => unknown) =>
    work((attributes) => spans.set(name, { ...attributes })),
}))

it.skipIf(!process.env.DATABASE_URL)('finishes a slow battle write while other battles keep being written', async () => {
  const fresh = await freshDatabase()
  const write = (pauses: number) =>
    inTransaction(fresh.database, async (tx: Context) => {
      await touchBattle(tx, randomUUID())
      for (let pause = 0; pause < pauses; pause++) await tx.sql.execute(sql`select pg_sleep(0.002)`)
    })
  const played = new AbortController()
  try {
    const others = Array.from({ length: 6 }, async () => {
      while (!played.signal.aborted) await write(1)
    })
    await expect(write(40).finally(() => played.abort())).resolves.toBeDefined()
    await Promise.all(others)
  } finally {
    played.abort()
    await fresh.close()
  }
})

it.skipIf(!process.env.DATABASE_URL)('counts every attempt a write took, for its span', async () => {
  const fresh = await freshDatabase()
  const timing = { attempts: 0, beginWaitMs: 0 }
  let lost = 2
  try {
    const written = inTransaction(
      fresh.database,
      async (tx) => {
        await tx.sql.execute(sql`select 1`)
        if (lost-- > 0) throw Object.assign(new Error('could not serialize access'), { code: '40001' })
        return 'written'
      },
      undefined,
      timing,
    )
    await expect(written).resolves.toMatchObject({ value: 'written' })
    expect(timing.attempts).toBe(3)
    expect(timing.beginWaitMs).toBeGreaterThan(0)
  } finally {
    await fresh.close()
  }
})

it.skipIf(!process.env.DATABASE_URL)('says on a call’s span how often it ran and how long it waited to begin', async () => {
  const fresh = await freshDatabase()
  try {
    const operator = new ProductOperator(fresh.database)
    await operator.battleChangesRevision()
    await operator.createBattle({ id: randomUUID(), token: randomUUID(), userId: 'alice', opponentIds: ['bob'], now: Date.now() })
    for (const call of ['product.battle_changes_revision_now', 'product.create_battle'])
      expect(spans.get(call)).toEqual({ attempts: 1, begin_wait_ms: expect.any(Number), busy_ms: expect.any(Number) })
  } finally {
    await fresh.close()
  }
})
