import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { connect, openDatabase } from './database'

/** Names the migrated database a test run's suites copy, which `testDatabaseTemplate.ts` creates before them. */
export const TEMPLATE_VARIABLE = 'TEST_DATABASE_TEMPLATE'

/**
 * A new, migrated database on the `DATABASE_URL` server, so each integration suite starts empty and runs beside the others.
 * It copies the run's migrated template where there is one, as every migration again costs each suite most of a second.
 * A suite that seeds data in an older shape passes a folder holding only the migrations before the one it tests.
 */
export async function freshDatabase(migrationsFolder?: string) {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is required for integration tests')
  const name = `test_${randomUUID().replaceAll('-', '')}`
  const admin = connect(url)
  const template = migrationsFolder ? undefined : process.env[TEMPLATE_VARIABLE]
  await admin.execute(sql.raw(template ? `CREATE DATABASE ${name} TEMPLATE ${template}` : `CREATE DATABASE ${name}`))
  const target = new URL(url)
  target.pathname = `/${name}`
  const database = template ? connect(target.href, { bounded: false }) : await openDatabase(target.href, migrationsFolder)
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
