import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { finished } from 'node:stream/promises'
import { getTableColumns, getTableName, is } from 'drizzle-orm'
import { PgTable } from 'drizzle-orm/pg-core'
import postgres from 'postgres'
import { databaseUrl, openDatabase } from '../src/db/database.ts'
import * as productSchema from '../src/db/schema.ts'
import { savedListUnitCount } from '../src/core/attachedUnits.ts'
import { isEntryPoint } from './lib/entryPoint.ts'

/**
 * Copies production from SpacetimeDB and the auth SQLite file into an empty, migrated Postgres, then checks that every
 * table holds the same rows. Nothing may write to SpacetimeDB while it runs: the export pages by position.
 */

type Source = 'spacetime' | 'sqlite'
/** A target column, typed by Postgres's `information_schema.columns.data_type`. */
export type Column = { name: string; type: string }
type Table = { name: string; columns: Column[] }
type Value = unknown

const EXPORT_TIMEOUT_MS = 600_000
/**
 * Source tables Postgres does not keep: battle caches `battle_summaries` replaces (the server folds every summary after
 * it starts), and the per-scope revisions clients once caught up from, which Centrifugo's history replaces.
 */
const SKIPPED_TABLES = new Set([
  'battleActivity',
  'battleDigests',
  'battleFeedOrder',
  'battleFeedState',
  'battleFinishes',
  'battleStarts',
  'productRevisions',
])
/** Source fields Postgres does not keep: day buckets that stood in for range scans over `finishedAt`. */
const SKIPPED_FIELDS = new Set(['battleResults.finishedDay', 'ratingSteps.finishedDay'])

/**
 * A source value as the Postgres column holds it. The export tags u64 as `{ $u64 }` and leaves absent options out;
 * SQLite keeps dates as epoch milliseconds, flags as 0 or 1, and arrays and JSON as text.
 */
export function toPostgres(value: unknown, type: string, source: Source): Value {
  if (value === undefined || value === null) return null
  const wrong = () => new Error(`Cannot store ${JSON.stringify(value).slice(0, 80)} as ${type}`)
  switch (type) {
    case 'text':
      if (typeof value !== 'string') throw wrong()
      return value
    case 'bigint':
      if (typeof value === 'object' && '$u64' in value && typeof value.$u64 === 'string') return value.$u64
      if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value)
      if (typeof value === 'bigint') return value.toString()
      throw wrong()
    case 'integer':
    case 'smallint':
      if (!Number.isSafeInteger(value)) throw wrong()
      return value
    case 'double precision':
      if (typeof value !== 'number') throw wrong()
      return value
    case 'boolean':
      if (typeof value === 'boolean' && source === 'spacetime') return value
      if ((value === 0 || value === 1) && source === 'sqlite') return value === 1
      throw wrong()
    case 'timestamp with time zone':
      // Milliseconds since 1973 at the earliest, so a seconds value is caught rather than stored in 1970.
      if (source !== 'sqlite' || !Number.isSafeInteger(value) || (value as number) < 1e11) throw wrong()
      return new Date(value as number)
    case 'ARRAY': {
      const array = source === 'sqlite' && typeof value === 'string' ? (JSON.parse(value) as unknown) : value
      if (!Array.isArray(array) || !array.every((item) => typeof item === 'string')) throw wrong()
      return array
    }
    case 'jsonb':
      if (source !== 'sqlite' || typeof value !== 'string') throw wrong()
      return JSON.parse(value)
  }
  throw new Error(`No conversion to ${type}`)
}

const escapeCopy = (text: string) => text.replace(/[\\\n\r\t]/g, (char) => ({ '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t' })[char]!)

/** A value in `COPY … FROM STDIN` text format. */
export function copyText(value: Value, type: string) {
  if (value === null) return '\\N'
  if (type === 'boolean') return value ? 't' : 'f'
  if (type === 'timestamp with time zone') return (value as Date).toISOString()
  if (type === 'jsonb') return escapeCopy(JSON.stringify(value))
  if (type === 'ARRAY') return escapeCopy(`{${(value as string[]).map((item) => `"${item.replace(/[\\"]/g, '\\$&')}"`).join(',')}}`)
  return escapeCopy(typeof value === 'string' ? value : JSON.stringify(value))
}

const sortedKeys = (_key: string, value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    : value

/** One form for a value whether it came from the source or back out of Postgres, which returns int8 as text. */
function canonical(value: Value, type: string) {
  if (value === null) return null
  if (type === 'timestamp with time zone') return (value as Date).toISOString()
  if (type === 'jsonb') return JSON.stringify(value, sortedKeys)
  if (type === 'bigint') return typeof value === 'string' ? value : JSON.stringify(value)
  return value
}

/** Row count and an order-independent sum of row hashes, so the source and Postgres can be read in any order. */
class Checksum {
  rows = 0
  private sum = 0n

  add(row: Value[], columns: Column[]) {
    const text = JSON.stringify(row.map((value, index) => canonical(value, columns[index]!.type)))
    this.sum = (this.sum + BigInt(`0x${createHash('sha256').update(text).digest('hex')}`)) % 2n ** 256n
    this.rows++
  }

  get digest() {
    return `${this.rows}:${this.sum.toString(16).padStart(64, '0')}`
  }
}

type Sql = postgres.Sql

async function targetTables(sql: Sql) {
  const rows = await sql<{ table_name: string; column_name: string; data_type: string }[]>`
    SELECT table_name, column_name, data_type FROM information_schema.columns
    WHERE table_schema = 'public' ORDER BY table_name, ordinal_position`
  const tables = new Map<string, Table>()
  for (const row of rows) {
    const table = tables.get(row.table_name) ?? { name: row.table_name, columns: [] }
    table.columns.push({ name: row.column_name, type: row.data_type })
    tables.set(row.table_name, table)
  }
  return tables
}

/** Product tables by the module's name for them, with each row field's Postgres column. */
function productTables(tables: Map<string, Table>) {
  return new Map(
    Object.entries(productSchema).flatMap(([name, table]) => {
      if (!is(table, PgTable)) return []
      const target = tables.get(getTableName(table))
      if (!target) throw new Error(`Postgres has no ${getTableName(table)} table; migrate it first`)
      const fields = Object.entries(getTableColumns(table)).map(([field, column]) => ({
        field,
        column: target.columns.find((candidate) => candidate.name === column.name)!,
      }))
      return [[name, { table: target, fields }] as const]
    }),
  )
}

async function exportPage(table: string, offset: number) {
  const url = new URL(`/v1/database/${process.env.SPACETIME_DATABASE}/call/export_product_rows`, process.env.SPACETIME_URL)
  const response = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.SPACETIME_OPERATOR_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify([table, offset]),
    signal: AbortSignal.timeout(EXPORT_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`export_product_rows ${table}@${offset}: ${response.status} ${(await response.text()).slice(0, 300)}`)
  return JSON.parse((await response.json()) as string) as { tables?: string[]; rows: Record<string, unknown>[]; next: number | null }
}

/** Every product table's pages, one JSON line per page. */
async function exportProduct(file: string) {
  const out = createWriteStream(file, { mode: 0o600 })
  const { tables = [] } = await exportPage('', 0)
  for (const table of tables) {
    let offset: number | null = 0
    let rows = 0
    while (offset !== null) {
      const page = await exportPage(table, offset)
      if (!out.write(`${JSON.stringify({ table, rows: page.rows })}\n`)) await new Promise((resolve) => out.once('drain', resolve))
      rows += page.rows.length
      offset = page.next
    }
    console.log(`  ${table}: ${rows}`)
  }
  out.end()
  await finished(out)
  return tables
}

async function* exportedPages(file: string) {
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    if (!line) continue
    const page = JSON.parse(line) as { table: string; rows: Record<string, unknown>[] }
    if (!SKIPPED_TABLES.has(page.table)) yield page
  }
}

/**
 * A stored offline action's result, as JSON of what the action returned. The module stored most as JSON of the JSON
 * text the action returned, which is unwrapped once.
 */
export function receiptResult(stored: string) {
  const decoded: unknown = JSON.parse(stored)
  return typeof decoded === 'string' ? decoded : stored
}

function productRow(table: string, row: Record<string, unknown>, fields: { field: string; column: Column }[]) {
  const unknown = Object.keys(row).filter((key) => !SKIPPED_FIELDS.has(`${table}.${key}`) && !fields.some(({ field }) => field === key))
  if (unknown.length) throw new Error(`${table} has fields Postgres lacks: ${unknown.join(', ')}`)
  return fields.map(({ field, column }) => {
    try {
      if (table === 'syncReceipts' && field === 'result') return receiptResult(row[field] as string)
      if (table === 'rosters' && field === 'unitCount') return savedListUnitCount(row.picks as string)
      return toPostgres(row[field], column.type, 'spacetime')
    } catch (error) {
      throw new Error(`${table}.${field}: ${(error as Error).message}`, { cause: error })
    }
  })
}

function openSqlite(file: string) {
  const sqlite = new DatabaseSync(file, { readOnly: true })
  const tables = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations'")
    .all()
    .map((row) => row.name as string)
  return { sqlite, tables }
}

function* sqliteRows(sqlite: DatabaseSync, table: Table) {
  const present = sqlite
    .prepare(`PRAGMA table_info("${table.name}")`)
    .all()
    .map((row) => row.name as string)
  const missing = present.filter((name) => !table.columns.some((column) => column.name === name))
  if (missing.length) throw new Error(`${table.name} has columns Postgres lacks: ${missing.join(', ')}`)
  for (const row of sqlite.prepare(`SELECT * FROM "${table.name}"`).iterate()) {
    yield table.columns.map((column) => {
      try {
        return toPostgres(row[column.name], column.type, 'sqlite')
      } catch (error) {
        throw new Error(`${table.name}.${column.name}: ${(error as Error).message}`, { cause: error })
      }
    })
  }
}

async function copyInto(sql: Sql, table: Table, rows: Iterable<Value[]>) {
  const stream = await sql`COPY ${sql(table.name)} (${sql(table.columns.map((column) => column.name))}) FROM STDIN`.writable()
  for (const row of rows) {
    const line = `${row.map((value, index) => copyText(value, table.columns[index]!.type)).join('\t')}\n`
    if (!stream.write(line)) await new Promise((resolve) => stream.once('drain', resolve))
  }
  stream.end()
  await finished(stream)
}

/** Auth tables reference each other, so a table is copied only after every table it points at. */
async function referenceOrder(sql: Sql, names: string[]) {
  const references = await sql<{ child: string; parent: string }[]>`
    SELECT conrelid::regclass::text AS child, confrelid::regclass::text AS parent FROM pg_constraint
    WHERE contype = 'f' AND connamespace = 'public'::regnamespace`
  const unquote = (name: string) => name.replace(/^"|"$/g, '')
  const ordered: string[] = []
  const visit = (name: string) => {
    if (ordered.includes(name)) return
    for (const { child, parent } of references) if (unquote(child) === name && unquote(parent) !== name) visit(unquote(parent))
    if (names.includes(name)) ordered.push(name)
  }
  for (const name of names) visit(name)
  return ordered
}

async function timed<T>(step: string, run: () => Promise<T>) {
  const started = performance.now()
  console.log(`${step}…`)
  const result = await run()
  console.log(`${step}: ${((performance.now() - started) / 1000).toFixed(1)} s`)
  return result
}

/** Fills Postgres in one transaction, so a failure leaves it empty for another attempt. */
async function importAll(sql: Sql, tables: Map<string, Table>, file: string, authFile: string) {
  const product = productTables(tables)
  const { sqlite, tables: authTables } = openSqlite(authFile)
  try {
    await sql.begin(async (transaction) => {
      for (const table of tables.values()) {
        const [held] = await transaction`SELECT 1 FROM ${transaction(table.name)} LIMIT 1`
        if (held) throw new Error(`${table.name} already holds rows; the cutover needs an empty database`)
      }
      for await (const { table, rows } of exportedPages(file)) {
        const target = product.get(table)
        if (!target) throw new Error(`Postgres has no table for the module's ${table}`)
        await copyInto(
          transaction as unknown as Sql,
          target.table,
          rows.map((row) => productRow(table, row, target.fields)),
        )
      }
      for (const name of await referenceOrder(transaction as unknown as Sql, authTables)) {
        const table = tables.get(name)
        if (!table) throw new Error(`Postgres has no ${name} table for the auth database's`)
        await copyInto(transaction as unknown as Sql, table, sqliteRows(sqlite, table))
      }
      // Identity columns hand out the next value from their own sequence, which copied rows never advanced.
      const identities = await transaction<{ table_name: string; column_name: string }[]>`
        SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND is_identity = 'YES'`
      for (const { table_name, column_name } of identities) {
        await transaction`SELECT setval(pg_get_serial_sequence(${`"${table_name}"`}, ${column_name}), max, true)
          FROM (SELECT max(${transaction(column_name)}) AS max FROM ${transaction(table_name)}) AS copied WHERE max IS NOT NULL`
      }
    })
  } finally {
    sqlite.close()
  }
  for (const table of tables.values()) await sql`ANALYZE ${sql(table.name)}`
}

/** Compares every table's rows in Postgres with the export and the auth database; returns the tables that differ. */
async function verify(sql: Sql, tables: Map<string, Table>, file: string, authFile: string) {
  const expected = new Map<string, Checksum>()
  const sum = (name: string) => expected.get(name) ?? expected.set(name, new Checksum()).get(name)!
  const product = productTables(tables)
  for await (const { table, rows } of exportedPages(file)) {
    const target = product.get(table)!
    for (const row of rows) sum(target.table.name).add(productRow(table, row, target.fields), target.table.columns)
  }
  const { sqlite, tables: authTables } = openSqlite(authFile)
  try {
    for (const name of authTables) for (const row of sqliteRows(sqlite, tables.get(name)!)) sum(name).add(row, tables.get(name)!.columns)
  } finally {
    sqlite.close()
  }
  const mismatched: string[] = []
  for (const table of tables.values()) {
    const actual = new Checksum()
    const names = table.columns.map((column) => column.name)
    for await (const rows of sql`SELECT ${sql(names)} FROM ${sql(table.name)}`.values().cursor(10_000)) {
      for (const row of rows) actual.add(row as Value[], table.columns)
    }
    const wanted = expected.get(table.name)?.digest ?? new Checksum().digest
    console.log(
      `  ${table.name}: ${actual.rows} rows${actual.digest === wanted ? '' : ` MISMATCH (expected ${wanted}, got ${actual.digest})`}`,
    )
    if (actual.digest !== wanted) mismatched.push(table.name)
  }
  return mismatched
}

async function main() {
  const url = databaseUrl()
  const authFile = process.env.AUTH_SQLITE_PATH
  if (!authFile || !process.env.SPACETIME_URL || !process.env.SPACETIME_DATABASE || !process.env.SPACETIME_OPERATOR_TOKEN) {
    throw new Error('Set AUTH_SQLITE_PATH, SPACETIME_URL, SPACETIME_DATABASE and SPACETIME_OPERATOR_TOKEN')
  }
  await timed('migrate', async () => (await openDatabase(url)).$client.end())
  const sql = postgres(url, { max: 1, onnotice: false })
  const work = await mkdtemp(path.join(tmpdir(), 'cutover-'))
  try {
    const file = path.join(work, 'product.jsonl')
    const tables = await targetTables(sql)
    await timed('export', () => exportProduct(file))
    await timed('import', () => importAll(sql, tables, file, authFile))
    const mismatched = await timed('verify', () => verify(sql, tables, file, authFile))
    if (mismatched.length) throw new Error(`Verify failed for ${mismatched.join(', ')}`)
    console.log('Every table matches.')
  } finally {
    await rm(work, { recursive: true, force: true })
    await sql.end()
  }
}

if (isEntryPoint(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
}
