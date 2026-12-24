import { eq, getTableColumns, getTableName, is, type Column } from 'drizzle-orm'
import { PgTable, type PgColumn } from 'drizzle-orm/pg-core'
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type { Sql, TransactionSql } from 'postgres'
import { savedListUnitCount } from '../../core/attachedUnits'
import { savedListIsCustom } from '../../core/customUnits'
import type { AppDatabase } from '../../db/database'
import * as schema from '../../db/schema'

// The product procedures read tables through `tx.db.<table>.<column>`: `find` reads one row, `filter` all matching rows,
// and optional columns read as `undefined` and `bigint` columns as bigints.

type Tables = { [K in keyof typeof schema as (typeof schema)[K] extends PgTable ? K : never]: (typeof schema)[K] }
type Optional<T> = { [K in keyof T]: null extends T[K] ? Exclude<T[K], null> | undefined : T[K] }
export type RowOf<T extends PgTable> = Optional<T['$inferSelect']>
// Columns the table API derives on every write, so callers never pass them.
type Derived = 'unitCount' | 'hasCustomUnits'
type InsertOf<T extends PgTable> = Omit<Optional<T['$inferInsert']>, Derived>

export interface Index<Row, Value> {
  find(value: Value): Promise<Row | null>
  filter(value: Value): Promise<Row[]>
  /** Every row whose column equals one of `values`. */
  filterAny(values: readonly Value[]): Promise<Row[]>
  /** Every row whose column is at least `value`. */
  from(value: Value): Promise<Row[]>
  /** Deletes every row whose column equals `value`, returning whether any did. */
  delete(value: Value): Promise<boolean>
  /** Replaces the row whose column equals the row's own value; the row must exist. */
  update(row: Row): Promise<Row>
}

export type TableApi<T extends PgTable> = {
  insert(row: InsertOf<T>): Promise<RowOf<T>>
  /** Deletes the row with this row's primary key. */
  delete(row: RowOf<T>): Promise<boolean>
  iter(): Promise<RowOf<T>[]>
  count(): Promise<bigint>
} & { [C in keyof RowOf<T>]-?: Index<RowOf<T>, Exclude<RowOf<T>[C], undefined>> } & (T extends typeof schema.collectionPhotos
    ? { row: Index<RowOf<T>, string> }
    : unknown)

type View<Row> = { iter(): Promise<Row[]> } & {
  [C in keyof Row]-?: Pick<Index<Row, Exclude<Row[C], undefined>>, 'find' | 'filter' | 'filterAny'>
}
type RosterHeader = Omit<RowOf<typeof schema.rosters>, (typeof views.rosterHeaders.without)[number]>
export type SealedEntryHeader = Omit<RowOf<typeof schema.sealedEventEntries>, (typeof views.sealedEntryHeaders.without)[number]>

export type Db = { [K in keyof Tables]: TableApi<Tables[K]> } & {
  rosterHeaders: View<RosterHeader>
  sealedEntryHeaders: View<SealedEntryHeader>
  battleFinishes: View<Omit<RowOf<typeof schema.battleSummaries>, (typeof views.battleFinishes.without)[number]>>
}

/** Drizzle over the transaction's own connection, for the few statements the table API cannot express. */
export type Transaction = PostgresJsDatabase

/** Named indexes that are not a column's own name. */
const indexAliases: Partial<Record<keyof Tables, Record<string, string>>> = { collectionPhotos: { row: 'key' } }

// Read-only views of a table without its widest columns, for reads that scan many rows and show few in full.
const views = {
  rosterHeaders: { of: 'rosters', table: schema.rosters, without: ['picks', 'prep', 'tags'] },
  // Who entered an event and on what terms, never the list they sealed.
  sealedEntryHeaders: { of: 'sealedEventEntries', table: schema.sealedEventEntries, without: ['rosterSnapshot'] },
  battleFinishes: { of: 'battleSummaries', table: schema.battleSummaries, without: ['digest'] },
} as const

const tableEntries = Object.entries(schema as Record<string, unknown>).filter((entry): entry is [keyof Tables, PgTable] =>
  is(entry[1], PgTable),
)

function fromDatabase(row: Record<string, unknown>) {
  for (const key of Object.keys(row)) if (row[key] === null) row[key] = undefined
  return row
}

// Stored so list reads never parse picks, and derived here on every write so none can leave it stale.
const derivedColumns: Partial<Record<keyof Tables, (row: Record<string, unknown>) => Record<string, unknown>>> = {
  rosters: (row) => ({
    unitCount: savedListUnitCount(row.picks as string),
    // Null, not false, for a list without one, so the rows stored before the column read the same.
    hasCustomUnits: savedListIsCustom(row.picks as string) || undefined,
  }),
}

function toDatabase(
  columns: Record<string, Column>,
  input: Record<string, unknown>,
  inserting: boolean,
  derive?: (row: Record<string, unknown>) => Record<string, unknown>,
) {
  const row = derive ? { ...input, ...derive(input) } : input
  const values: Record<string, unknown> = {}
  for (const [key, column] of Object.entries(columns)) {
    const value = row[key]
    // An identity column inserted as 0n or left out takes the next value.
    if (inserting && column.generatedIdentity && (value === undefined || value === 0n)) continue
    if (value === undefined && inserting && column.hasDefault) continue
    values[key] = value === undefined ? null : value
  }
  return values
}

/**
 * A table's reads, compiled once: procedures make hundreds of single-row lookups, and building each through Drizzle's
 * query builder cost more than the query. Rows decode through Drizzle's own column mappers, so they read as its selects do.
 */
function compiled(tableKey: keyof Tables, table: PgTable, without: readonly string[] = []) {
  const name = getTableName(table)
  const entries = Object.entries(getTableColumns(table) as Record<string, PgColumn>).filter(([key]) => !without.includes(key))
  const columns = Object.fromEntries(entries)
  const select = `select ${entries.map(([, column]) => `"${column.name}"`).join(', ')} from "${name}"`
  const reads = new Map<string, { column: PgColumn; one: string; all: string; any: string; from: string }>()
  return {
    table,
    name,
    columns,
    derive: derivedColumns[tableKey],
    primary: entries.find(([, column]) => column.primary)?.[0],
    select,
    count: `select count(*) as rows from "${name}"`,
    decode: (raw: Record<string, unknown>) => {
      const row: Record<string, unknown> = {}
      for (const [key, column] of entries) {
        const value = raw[column.name]
        row[key] = value === null || value === undefined ? undefined : column.mapFromDriverValue(value)
      }
      return row
    },
    readsOf: (key: string) => {
      let found = reads.get(key)
      if (!found) {
        const column = columns[key]
        if (!column) throw new Error(`No column ${key} on ${name}`)
        const where = `${select} where "${column.name}"`
        found = {
          column,
          one: `${where} = $1 limit 1`,
          all: `${where} = $1`,
          any: `${where} = any($1::${column.getSQLType()}[])`,
          from: `${where} >= $1`,
        }
        reads.set(key, found)
      }
      return found
    },
  }
}

const compiledTables = new Map([
  ...tableEntries.map(([name, table]) => [name as string, compiled(name, table)] as const),
  ...Object.entries(views).map(([name, view]) => [name, compiled(view.of, view.table, view.without)] as const),
])

function tableApi(
  raw: TransactionSql,
  sql: Transaction,
  { table, name, columns, primary, select, count, decode, readsOf, derive }: ReturnType<typeof compiled>,
  aliases: Record<string, string> = {},
) {
  const query = async (text: string, parameters: unknown[] = []) =>
    (await raw.unsafe(text, parameters as never[], { prepare: true })).map((row) => decode(row as Record<string, unknown>))
  const written = async (rows: Promise<Record<string, unknown>[]>) => (await rows).map(fromDatabase)
  const index = (key: string) => {
    const { column, one, all, any, from } = readsOf(key)
    return {
      find: async (value: unknown) => (await query(one, [column.mapToDriverValue(value)]))[0] ?? null,
      filter: (value: unknown) => query(all, [column.mapToDriverValue(value)]),
      filterAny: async (values: unknown[]) => (values.length ? query(any, [values.map((value) => column.mapToDriverValue(value))]) : []),
      from: (value: unknown) => query(from, [column.mapToDriverValue(value)]),
      delete: async (value: unknown) => (await sql.delete(table).where(eq(column, value)).returning()).length > 0,
      update: async (row: Record<string, unknown>) => {
        const [updated] = await written(
          sql
            .update(table)
            .set(toDatabase(columns, row, false, derive))
            .where(eq(column, row[key]))
            .returning(),
        )
        if (!updated) throw new Error(`No ${name} row to update`)
        return updated
      },
    }
  }
  const api: Record<string, unknown> = {
    insert: async (row: Record<string, unknown>) =>
      (
        await written(
          sql
            .insert(table)
            .values(toDatabase(columns, row, true, derive))
            .returning(),
        )
      )[0],
    delete: async (row: Record<string, unknown>) => {
      if (!primary) throw new Error(`${name} has no primary key`)
      return (await sql.delete(table).where(eq(columns[primary]!, row[primary])).returning()).length > 0
    },
    iter: () => query(select),
    count: async () => BigInt((await raw.unsafe(count, [], { prepare: true }))[0]?.rows as number),
  }
  const indexes = new Map<string, ReturnType<typeof index>>()
  return new Proxy(api, {
    get: (target, property: string) => {
      if (target[property]) return target[property]
      const key = aliases[property] ?? property
      let found = indexes.get(key)
      if (!found) indexes.set(key, (found = index(key)))
      return found
    },
  })
}

/** Builds each table's API on first use, since a call touches a handful of the schema's tables. */
function tableDatabase(raw: TransactionSql, sql: Transaction): Db {
  const built = new Map<string, unknown>()
  return new Proxy({} as Db, {
    get: (_target, name: string) => {
      const table = compiledTables.get(name)
      if (!table) return undefined
      let api = built.get(name)
      if (!api) built.set(name, (api = tableApi(raw, sql, table, indexAliases[name as keyof Tables])))
      return api
    },
  })
}

/** A refusal the caller caused, which the web server reports as the caller's error rather than a failure. */
export class SenderError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SenderError'
  }
}

export type ProductScope =
  | 'rosters'
  | 'collection'
  | 'favourites'
  | 'saved-lists'
  | 'deployment-plans'
  | 'friends'
  | 'invites'
  | 'onboarding'
  | 'settings'
  | 'sealed-events'
  | 'groups'
  | 'battles'
  | 'simulator'
  | 'achievements'
  | 'notifications'

export type PublicScope =
  | 'collection'
  | 'battles'
  | 'rosters'
  | 'sealed-events'
  | 'groups'
  | 'invites'
  | 'standings'
  | 'opponents'
  | 'discover-activity'

/** What a transaction changed that live clients should refetch, published only once it commits. */
export type Signals = {
  users: Map<string, Set<ProductScope>>
  public: Set<PublicScope>
  admin: boolean
  /** Battles whose log, scoring drafts or frozen rules changed. */
  battles: Map<string, Set<'log' | 'drafts' | 'rules'>>
  /** The command each battle's log now ends on, or null when the call changed it other than by appending. */
  seqs: Map<string, number | null>
}

const emptySignals = (): Signals => ({ users: new Map(), public: new Set(), admin: false, battles: new Map(), seqs: new Map() })

export type Context = {
  db: Db
  /** When the call began, in milliseconds since the epoch, one value for every row it writes. */
  now: bigint
  signals: Signals
  /** The transaction itself, for the few reads that need SQL the table API cannot express. */
  sql: Transaction
  /** Work that must see every write the transaction makes, run once per key just before it commits. */
  beforeCommit: Map<string, () => Promise<void>>
}

// Postgres asks for a retry on serialization failure and deadlock; a unique violation between two serializable writers
// is the same race seen from the index, and a genuine duplicate fails again on every attempt.
const RETRIED = new Set(['40001', '40P01', '23505'])
const ATTEMPTS = 8
// Every battle write reads the newest `battle_changes` revision, so one that commits meanwhile aborts any slower one, which
// loses each attempt for as long as others keep writing. From this attempt a write holds the others back until it is done.
const TURN_ATTEMPT = 4

function errorCode(error: unknown): string | undefined {
  for (let current = error; current && typeof current === 'object'; current = (current as { cause?: unknown }).cause)
    if (typeof (current as { code?: unknown }).code === 'string') return (current as { code: string }).code
  return undefined
}

// A read sees one consistent snapshot without the predicate locks serializable takes, so it never waits on or aborts a
// write; Postgres refuses any write it attempts.
const READ = 'isolation level repeatable read read only'
const WRITE = 'isolation level serializable'

/** What a call spent besides its own queries: how often it ran, and how long it waited for a connection and to begin. */
export type TransactionTiming = { attempts: number; beginWaitMs: number }

/**
 * Runs `run` as one transaction, retried on conflict, so each procedure behaves as if it ran alone while unrelated
 * calls run side by side. `run` may run more than once and must do nothing outside it.
 */
export async function inTransaction<T>(
  database: AppDatabase,
  run: (tx: Context) => Promise<T>,
  mode: typeof READ | typeof WRITE = WRITE,
  timing: TransactionTiming = { attempts: 0, beginWaitMs: 0 },
) {
  for (let attempt = 1; ; attempt++) {
    const signals = emptySignals()
    timing.attempts = attempt
    const asked = performance.now()
    try {
      // One `begin isolation level …` statement, where Drizzle's own transaction sends `begin` and `set transaction` apart.
      const value = await database.$client.begin(mode, async (raw) => {
        timing.beginWaitMs += performance.now() - asked
        // Drizzle reads the pool's type parsers from `client.options`, which a transaction handle does not carry.
        const sql = drizzle({ client: Object.assign(raw, { options: database.$client.options }) as unknown as Sql })
        const beforeCommit = new Map<string, () => Promise<void>>()
        // Before anything else, since the first query fixes the snapshot and `lock table` takes none.
        if (mode === WRITE && attempt >= TURN_ATTEMPT) await raw`lock table battle_changes in share row exclusive mode`
        const result = await run({ db: tableDatabase(raw, sql), now: BigInt(Date.now()), signals, sql, beforeCommit })
        for (const finish of beforeCommit.values()) await finish()
        return result
      })
      return { value, signals }
    } catch (error) {
      if (attempt >= ATTEMPTS || !RETRIED.has(errorCode(error) ?? '')) throw error
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 5 * attempt))
    }
  }
}

// Argument decoders, positional as the web server sends them, named as the procedures read them.
type Decoder<T> = { decode(value: unknown): T }
const decoder = <T>(decode: (value: unknown) => T): Decoder<T> => ({ decode })
const expect = <T>(test: (value: unknown) => value is T, name: string) =>
  decoder((value) => {
    if (!test(value)) throw new SenderError(`Invalid ${name} argument`)
    return value
  })
const integer = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) || typeof value === 'bigint'

export const t = {
  string: () => expect((value): value is string => typeof value === 'string', 'string'),
  bool: () => expect((value): value is boolean => typeof value === 'boolean', 'bool'),
  u8: () => decoder((value) => Number(expect((v): v is number | bigint => integer(v) && Number(v) < 256, 'u8').decode(value))),
  u32: () => decoder((value) => Number(expect((v): v is number | bigint => integer(v) && Number(v) < 2 ** 32, 'u32').decode(value))),
  u64: () => decoder((value) => BigInt(expect((v): v is number | bigint => integer(v), 'u64').decode(value))),
  array: <T>(item: Decoder<T>) =>
    decoder((value) => {
      if (!Array.isArray(value)) throw new SenderError('Invalid array argument')
      return value.map((element) => item.decode(element))
    }),
  /** A value, or null for none. */
  option: <T>(item: Decoder<T>) =>
    decoder((value): T | undefined => (value === null || value === undefined ? undefined : item.decode(value))),
}

type Spec = Record<string, Decoder<unknown>>
type Input<S extends Spec> = { [K in keyof S]: S[K] extends Decoder<infer T> ? T : never }

export type Procedure = {
  spec: Spec
  run(database: AppDatabase, input: never, timing?: TransactionTiming): Promise<{ value: unknown; signals: Signals }>
}

/** A product call: `run` reads and writes through one transaction and returns what the caller reads. */
export function procedure<S extends Spec, R>(spec: S, run: (tx: Context, input: Input<S>) => Promise<R> | R): Procedure {
  return { spec, run: (database, input: Input<S>, timing) => inTransaction(database, async (tx) => run(tx, input), WRITE, timing) }
}

/** A product call that only reads, run read-only on one snapshot. */
export function readProcedure<S extends Spec, R>(spec: S, run: (tx: Context, input: Input<S>) => Promise<R> | R): Procedure {
  return { spec, run: (database, input: Input<S>, timing) => inTransaction(database, async (tx) => run(tx, input), READ, timing) }
}

export function isProcedure(value: unknown): value is Procedure {
  return !!value && typeof value === 'object' && 'spec' in value && 'run' in value
}

export function decodeArguments(spec: Spec, positional: unknown) {
  const names = Object.keys(spec)
  if (!Array.isArray(positional) || positional.length !== names.length) throw new SenderError('Wrong number of arguments')
  return Object.fromEntries(names.map((name, index) => [name, spec[name]!.decode(positional[index])]))
}
