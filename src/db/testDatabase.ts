import { randomUUID } from 'node:crypto'
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sql } from 'drizzle-orm'
import { connect, openDatabase } from './database'

/** Names the migrated database a test run's suites copy, which `testDatabaseTemplate.ts` creates before them. */
export const TEMPLATE_VARIABLE = 'TEST_DATABASE_TEMPLATE'

/**
 * Copies the run's migrated template where there is one, since migrating again costs each suite most of a second; a suite that
 * seeds older data passes a folder of only the migrations before the one it tests.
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

/** A copy of the migrations folder whose journal stops before `tag`, so the database migrates only that far. */
export async function migrationsBefore(tag: string) {
  const folder = await mkdtemp(path.join(tmpdir(), 'migrations-'))
  await cp(path.resolve('drizzle'), folder, { recursive: true })
  const journalPath = path.join(folder, 'meta', '_journal.json')
  const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { tag: string }[] }
  const index = journal.entries.findIndex((entry) => entry.tag === tag)
  if (index < 1) throw new Error(`${tag} is not a migration with earlier ones before it`)
  await writeFile(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, index) }))
  return folder
}
