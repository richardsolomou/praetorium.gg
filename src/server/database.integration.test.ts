import { eq, sql } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connect, migrateDatabase, openDatabase, type AppDatabase } from '../db/database'
import { userOnboarding } from '../db/schema'

// Skipped without a server so the default suite stays offline; CI supplies DATABASE_URL so the real connection runs.
const url = process.env.DATABASE_URL

describe.skipIf(!url)('PostgreSQL against a running server', () => {
  let database: AppDatabase
  beforeAll(async () => {
    database = await openDatabase(url!)
  })
  afterAll(() => database.$client.end({ timeout: 5 }))

  it('parses bigint and numeric columns as numbers', async () => {
    const [row] = await database.execute(sql`SELECT 42::bigint AS count, 1.5::numeric AS amount`)
    expect(row).toEqual({ count: 42, amount: 1.5 })
  })

  it('applies every checked-in migration', async () => {
    const [row] = await database.execute<{ applied: number }>(sql`SELECT count(*) AS applied FROM drizzle.__drizzle_migrations`)
    expect(row?.applied).toBe(readMigrationFiles({ migrationsFolder: 'drizzle' }).length)
  })

  it('reads and writes the schema', async () => {
    const userId = randomUUID()
    const [created] = await database.insert(userOnboarding).values({ userId, welcomed: true }).returning()
    const found = await database.select().from(userOnboarding).where(eq(userOnboarding.userId, userId))
    await database.delete(userOnboarding).where(eq(userOnboarding.userId, userId))
    expect(found).toEqual([created])
  })

  it('lets two instances migrate a new database at the same time', async () => {
    const name = `app_test_${randomUUID().replaceAll('-', '')}`
    await database.execute(sql.raw(`CREATE DATABASE ${name}`))
    const target = new URL(url!)
    target.pathname = `/${name}`
    const instances = [connect(target.href), connect(target.href)]
    try {
      await Promise.all(instances.map((instance) => migrateDatabase(instance, 'drizzle')))
      const [row] = await instances[0]!.execute<{ applied: number }>(sql`SELECT count(*) AS applied FROM drizzle.__drizzle_migrations`)
      expect(row?.applied).toBe(readMigrationFiles({ migrationsFolder: 'drizzle' }).length)
    } finally {
      await Promise.all(instances.map((instance) => instance.$client.end({ timeout: 5 })))
      await database.execute(sql.raw(`DROP DATABASE ${name} WITH (FORCE)`))
    }
  })
})
