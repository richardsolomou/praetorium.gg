import { count, eq, getTableColumns, inArray, is, type Column } from 'drizzle-orm'
import { PgTable } from 'drizzle-orm/pg-core'
import type { AppDatabase } from '../../db/database'
import * as schema from '../../db/schema'

// The product procedures read tables through `tx.db.<table>.<column>`: `find` reads one row, `filter` all matching rows,
// and optional columns read as `undefined` and `bigint` columns as bigints.

type Tables = { [K in keyof typeof schema as (typeof schema)[K] extends PgTable ? K : never]: (typeof schema)[K] }
type Optional<T> = { [K in keyof T]: null extends T[K] ? Exclude<T[K], null> | undefined : T[K] }
export type RowOf<T extends PgTable> = Optional<T['$inferSelect']>
type InsertOf<T extends PgTable> = Optional<T['$inferInsert']>

export interface Index<Row, Value> {
  find(value: Value): Promise<Row | null>
  filter(value: Value): Promise<Row[]>
  /** Every row whose column equals one of `values`. */
  filterAny(values: readonly Value[]): Promise<Row[]>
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

export type Db = { [K in keyof Tables]: TableApi<Tables[K]> }

export type Transaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0]

/** Named indexes that are not a column's own name. */
const indexAliases: Partial<Record<keyof Tables, Record<string, string>>> = { collectionPhotos: { row: 'key' } }

const tableEntries = Object.entries(schema as Record<string, unknown>).filter((entry): entry is [keyof Tables, PgTable] =>
  is(entry[1], PgTable),
)

function fromDatabase(row: Record<string, unknown>) {
  for (const key of Object.keys(row)) if (row[key] === null) row[key] = undefined
  return row
}

function toDatabase(columns: Record<string, Column>, row: Record<string, unknown>, inserting: boolean) {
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

function tableApi(tx: Transaction, table: PgTable, aliases: Record<string, string> = {}) {
  const columns = getTableColumns(table) as Record<string, Column>
  const primary = Object.entries(columns).find(([, column]) => column.primary)?.[0]
  const rows = async (query: Promise<Record<string, unknown>[]>) => (await query).map(fromDatabase)
  const index = (key: string) => {
    const column = columns[key]
    if (!column) throw new Error(`No column ${key} on ${table._.name}`)
    return {
      find: async (value: unknown) => (await rows(tx.select().from(table).where(eq(column, value)).limit(1)))[0] ?? null,
      filter: (value: unknown) => rows(tx.select().from(table).where(eq(column, value))),
      filterAny: async (values: unknown[]) => (values.length ? rows(tx.select().from(table).where(inArray(column, values))) : []),
      delete: async (value: unknown) => (await tx.delete(table).where(eq(column, value)).returning()).length > 0,
      update: async (row: Record<string, unknown>) => {
        const [updated] = await rows(
          tx
            .update(table)
            .set(toDatabase(columns, row, false))
            .where(eq(column, row[key]))
            .returning(),
        )
        if (!updated) throw new Error(`No ${table._.name} row to update`)
        return updated
      },
    }
  }
  const api: Record<string, unknown> = {
    insert: async (row: Record<string, unknown>) =>
      (
        await rows(
          tx
            .insert(table)
            .values(toDatabase(columns, row, true))
            .returning(),
        )
      )[0],
    delete: async (row: Record<string, unknown>) => {
      if (!primary) throw new Error(`${table._.name} has no primary key`)
      return (await tx.delete(table).where(eq(columns[primary]!, row[primary])).returning()).length > 0
    },
    iter: () => rows(tx.select().from(table)),
    count: async () => BigInt((await tx.select({ rows: count() }).from(table))[0]?.rows ?? 0),
  }
  return new Proxy(api, {
    get: (target, property: string) => target[property] ?? index(aliases[property] ?? property),
  })
}

function tableDatabase(tx: Transaction): Db {
  return Object.fromEntries(tableEntries.map(([name, table]) => [name, tableApi(tx, table, indexAliases[name])])) as unknown as Db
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
}

const emptySignals = (): Signals => ({ users: new Map(), public: new Set(), admin: false, battles: new Map() })

export type Context = {
  db: Db
  timestamp: { microsSinceUnixEpoch: bigint }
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

function errorCode(error: unknown): string | undefined {
  for (let current = error; current && typeof current === 'object'; current = (current as { cause?: unknown }).cause)
    if (typeof (current as { code?: unknown }).code === 'string') return (current as { code: string }).code
  return undefined
}

// A read sees one consistent snapshot without the predicate locks serializable takes, so it never waits on or aborts a
// write; Postgres refuses any write it attempts.
const READ = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const
const WRITE = { isolationLevel: 'serializable' } as const

/**
 * Runs `run` as one transaction, retried on conflict, so each procedure behaves as if it ran alone while unrelated
 * calls run side by side. `run` may run more than once and must do nothing outside it.
 */
export async function inTransaction<T>(database: AppDatabase, run: (tx: Context) => Promise<T>, mode: typeof READ | typeof WRITE = WRITE) {
  for (let attempt = 1; ; attempt++) {
    const signals = emptySignals()
    try {
      const value = await database.transaction(async (sql) => {
        const beforeCommit = new Map<string, () => Promise<void>>()
        const timestamp = { microsSinceUnixEpoch: BigInt(Date.now()) * 1000n }
        const result = await run({ db: tableDatabase(sql), timestamp, signals, sql, beforeCommit })
        for (const finish of beforeCommit.values()) await finish()
        return result
      }, mode)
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

export type Procedure = { spec: Spec; run(database: AppDatabase, input: never): Promise<{ value: unknown; signals: Signals }> }

/** A product call: `run` reads and writes through one transaction and returns what the caller reads. */
export function procedure<S extends Spec, R>(spec: S, run: (tx: Context, input: Input<S>) => Promise<R> | R): Procedure {
  return { spec, run: (database, input: Input<S>) => inTransaction(database, async (tx) => run(tx, input)) }
}

/** A product call that only reads, run read-only on one snapshot. */
export function readProcedure<S extends Spec, R>(spec: S, run: (tx: Context, input: Input<S>) => Promise<R> | R): Procedure {
  return { spec, run: (database, input: Input<S>) => inTransaction(database, async (tx) => run(tx, input), READ) }
}

export function isProcedure(value: unknown): value is Procedure {
  return !!value && typeof value === 'object' && 'spec' in value && 'run' in value
}

export function decodeArguments(spec: Spec, positional: unknown) {
  const names = Object.keys(spec)
  if (!Array.isArray(positional) || positional.length !== names.length) throw new SenderError('Wrong number of arguments')
  return Object.fromEntries(names.map((name, index) => [name, spec[name]!.decode(positional[index])]))
}
