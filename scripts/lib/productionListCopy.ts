import { createReadStream, createWriteStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'
import { createGunzip, createGzip } from 'node:zlib'

/**
 * The product names the copy's readers know. Sealed events are kept for their reveal time, and a table with no rows still writes
 * its product, which tells it from an older copy.
 */
const KEPT = {
  rosters: 'rosters',
  commands: 'commands',
  sealed_event_entries: 'sealedEventEntries',
  unit_loadouts: 'unitLoadouts',
  sealed_events: 'sealedEvents',
  // Its log doesn't say who sits where, and only a copy read over SSH holds it (`seatedTables`).
  battle_users: 'battleSeats',
}
type KeptTable = keyof typeof KEPT
const COLUMNS: Partial<Record<KeptTable, string>> = {
  sealed_events: 'id, revealed_at',
  // Never a guest's name.
  battle_users: 'battle_id, user_id, side, joined_at, claimed_seat',
}
const PAGE = 1_000

/** The tables a copy of a restored backup reads, so CI restores these alone: never the seats, which hold guests' names. */
export const keptTables = (): KeptTable[] => (Object.keys(KEPT) as KeptTable[]).filter((table) => table !== 'battle_users')
export const seatedTables = (): KeptTable[] => [...keptTables(), 'battle_users']

const camel = (name: string) => name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())

/**
 * For `psql -qAt -v ON_ERROR_STOP=1`: one JSON value per line, the snapshot's time first, then each table's name followed by its
 * rows.
 */
export const listCopyQuery = (tables: readonly KeptTable[] = keptTables()) =>
  [
    'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;',
    `SELECT json_build_object('capturedAt', now());`,
    ...tables.flatMap((table) => [
      `SELECT json_build_object('table', '${table}');`,
      `SELECT row_to_json(t) FROM (SELECT ${COLUMNS[table] ?? '*'} FROM ${table}) t;`,
    ]),
    'COMMIT;',
  ].join('\n')

/** Each line is `{ product, rows }` with fields in camel case, and the last is `{ end, capturedAt }`. */
export async function writeListCopy(rows: string, file: string, tables: readonly KeptTable[] = keptTables()) {
  async function* records() {
    let table: KeptTable | undefined
    let capturedAt: string | undefined
    let page: Record<string, unknown>[] = []
    let written = false
    const seen = new Set<string>()
    const flush = (last = false) => {
      const line = table && (page.length || (last && !written)) ? `${JSON.stringify({ product: KEPT[table], rows: page })}\n` : ''
      if (line) written = true
      page = []
      return line
    }
    for await (const line of createInterface({ input: createReadStream(rows), crlfDelay: Infinity })) {
      if (!line) continue
      const value = JSON.parse(line) as Record<string, unknown>
      if (Object.keys(value).length === 1 && 'capturedAt' in value) capturedAt = new Date(value.capturedAt as string).toISOString()
      else if (Object.keys(value).length === 1 && 'table' in value) {
        yield flush(true)
        table = value.table as KeptTable
        seen.add(table)
        written = false
      } else {
        page.push(Object.fromEntries(Object.entries(value).map(([key, field]) => [camel(key), field])))
        if (page.length === PAGE) yield flush()
      }
    }
    yield flush(true)
    // Output cut short at a line break parses cleanly, so a copy missing a table would pass as one with fewer lists.
    if (!capturedAt || tables.some((kept) => !seen.has(kept))) throw new Error('The production copy ended early')
    yield `${JSON.stringify({ end: capturedAt, capturedAt })}\n`
  }
  await pipeline(records, createGzip(), createWriteStream(file, { mode: 0o600 }))
}

export async function* listCopyRecords(file: string) {
  for await (const line of createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })) {
    if (!line) continue
    const { product, rows = [] } = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
    yield { product, rows }
  }
}
