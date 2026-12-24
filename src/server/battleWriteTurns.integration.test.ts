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
