import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import path from 'node:path'
import postgres from 'postgres'
import * as schema from './schema.ts'

export type AppDatabase = ReturnType<typeof connect>

/**
 * How many people have accounts, which is none until a preview is seeded: the automated accounts the migrations register
 * for playing every side are there before anyone signs up.
 */
export const signedUpCount = sql`select count(*) as players from "user" where "id" not in (select "user_id" from "practice_opponents")`

/** `DATABASE_URL`, checked without echoing it, since it carries the password. */
export function databaseUrl(env: NodeJS.ProcessEnv = process.env) {
  const url = env.DATABASE_URL?.trim()
  if (!url) throw new Error('DATABASE_URL is required')
  if (!URL.canParse(url) || !['postgres:', 'postgresql:'].includes(new URL(url).protocol)) {
    throw new Error('DATABASE_URL must be a postgres:// or postgresql:// URL')
  }
  return url
}

/**
 * A pool of up to ten connections. It connects on the first query, so creating it never fails on an unreachable server.
 * A bounded pool ends a statement or an idle open transaction after 30 seconds, so one stuck call cannot hold a
 * connection; migrations and scripts run long statements and wait on the migration lock, so their pools are unbounded.
 */
export function connect(url: string, { bounded = true } = {}) {
  const client = postgres(url, {
    max: 10,
    // JIT compiles the small queries here for longer than they run. Asynchronous commit can lose the last fraction of a
    // second of commits in a server crash, never corrupting anything, and saves a disk flush on every write.
    connection: {
      jit: 'off',
      synchronous_commit: 'off',
      ...(bounded && { statement_timeout: 30_000, idle_in_transaction_session_timeout: 30_000 }),
    },
    // Migrations raise notices such as "schema already exists, skipping" on every start.
    onnotice: false,
    // Postgres.js returns int8 and numeric as strings, which compare and add wrongly as numbers; values past 2^53 lose precision.
    types: {
      bigint: { to: 20, from: [20], serialize: (value: number) => String(value), parse: Number },
      numeric: { to: 1700, from: [1700], serialize: (value: number) => String(value), parse: Number },
    },
  })
  return drizzle({ client, schema })
}

/**
 * Connects and applies pending migrations. Migrations resolve from the working directory, which is the application
 * root in development, tests, and the production image.
 */
export async function openDatabase(url: string, migrationsFolder = path.resolve('drizzle')) {
  const database = connect(url, { bounded: false })
  try {
    await migrateDatabase(database, migrationsFolder)
    return database
  } catch (error) {
    await database.$client.end({ timeout: 5 })
    throw error
  }
}

/** Instances starting together take turns, since two concurrent migration transactions would both apply the same migration. */
export async function migrateDatabase(database: AppDatabase, migrationsFolder: string) {
  const session = await database.$client.reserve()
  try {
    await session`SELECT pg_advisory_lock(hashtext('drizzle-migrations'))`
    try {
      await migrate(database, { migrationsFolder })
    } finally {
      await session`SELECT pg_advisory_unlock(hashtext('drizzle-migrations'))`
    }
  } finally {
    session.release()
  }
}
