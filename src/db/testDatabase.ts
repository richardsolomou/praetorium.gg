import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { connect, openDatabase } from './database'

/**
 * A new, migrated database on the `DATABASE_URL` server, so each integration suite starts empty and runs beside the others.
 * A suite that seeds data in an older shape passes a folder holding only the migrations before the one it tests.
 */
export async function freshDatabase(migrationsFolder?: string) {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is required for integration tests')
  const name = `test_${randomUUID().replaceAll('-', '')}`
  const admin = connect(url)
  await admin.execute(sql.raw(`CREATE DATABASE ${name}`))
  const target = new URL(url)
  target.pathname = `/${name}`
  const database = await openDatabase(target.href, migrationsFolder)
  return {
    database,
    url: target.href,
    async close() {
      await database.$client.end({ timeout: 5 })
      await admin.execute(sql.raw(`DROP DATABASE ${name} WITH (FORCE)`))
      await admin.$client.end({ timeout: 5 })
    },
  }
}
