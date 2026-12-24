import { sql } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { freshDatabase } from '../db/testDatabase'
import { inTransaction, type Context } from './product/runtime'
import { touchBattle } from './product/procedures'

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
