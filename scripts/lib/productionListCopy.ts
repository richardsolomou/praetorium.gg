import { createReadStream, createWriteStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'
import { createGunzip, createGzip } from 'node:zlib'

/**
 * The product tables that hold players' lists and units, by the names the copy's readers know them: saved rosters, battle
 * commands (lists fielded into a battle), sealed entries and saved unit loadouts, and each sealed event's ID and reveal
 * time alone, so a reader can tell an entry still sealed from one whose event was revealed. A table with no rows still
 * writes its product, so a reader can tell it from an older copy.
 */
const KEPT = {
  rosters: 'rosters',
  commands: 'commands',
  sealed_event_entries: 'sealedEventEntries',
  unit_loadouts: 'unitLoadouts',
  sealed_events: 'sealedEvents',
  // Who sits on which side of each battle, which its log doesn't say: only in a copy read over SSH (`seatedTables`).
  battle_users: 'battleSeats',
}
type KeptTable = keyof typeof KEPT
/** The columns kept of a table the copy reads only in part; every other table is kept whole. */
const COLUMNS: Partial<Record<KeptTable, string>> = {
  sealed_events: 'id, revealed_at',
  // Never a guest's name.
  battle_users: 'battle_id, user_id, side, joined_at, claimed_seat',
}
const PAGE = 1_000

/** The tables a copy of a restored backup reads, so CI restores these alone: never the seats, which hold guests' names. */
export const keptTables = (): KeptTable[] => (Object.keys(KEPT) as KeptTable[]).filter((table) => table !== 'battle_users')
/** The tables a copy read over SSH reads: the seats too, for `scripts/savedBattlefields.ts`. */
export const seatedTables = (): KeptTable[] => [...keptTables(), 'battle_users']

const camel = (name: string) => name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())

/**
 * The tables read in one read-only snapshot, for `psql -qAt -v ON_ERROR_STOP=1`: one JSON value per output line, the
 * snapshot's time first, then each table's name followed by its rows.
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

/**
 * Writes the copy from `listCopyQuery`'s output for the same tables, gzipped: each line is `{ product, rows }` with the
 * rows' fields in camel case, and the last is `{ end, capturedAt }`, when the snapshot was taken.
 */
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

/** A copy's records in the order written, a table's rows in one or more of them; the last holds no product and no rows. */
export async function* listCopyRecords(file: string) {
  for await (const line of createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })) {
    if (!line) continue
    const { product, rows = [] } = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
    yield { product, rows }
  }
}
