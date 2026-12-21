import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'
import { overProductionSsh } from './productionCopy'

/**
 * The product tables that hold players' lists and units, by the names the copy's readers know them: saved rosters, battle
 * commands (lists fielded into a battle), sealed entries and saved unit loadouts, plus each sealed event's ID and reveal
 * time alone, so a reader can tell an entry still sealed from one whose event was revealed, and each battle freeze cache
 * row's status and size alone. A table with no rows still writes its product, so a reader can tell it from an older copy.
 */
const KEPT = {
  rosters: 'rosters',
  commands: 'commands',
  sealed_event_entries: 'sealedEventEntries',
  unit_loadouts: 'unitLoadouts',
  sealed_events: 'sealedEvents',
  battle_combat_freezes: 'battleCombatFreezes',
}
/** The columns kept of a table the copy reads only in part; every other table is kept whole. */
const COLUMNS: Partial<Record<keyof typeof KEPT, string>> = {
  sealed_events: 'id, revealed_at',
  // A freeze's status and size, not the freeze, which only `backfillCombatFreezes.ts` reads, and only these.
  battle_combat_freezes: 'key, battle_id, roster_seq, status, coalesce(octet_length(body), 0) AS body_bytes',
}
const PAGE = 1_000

const camel = (name: string) => name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())

/**
 * Keeps a private copy of every list players hold, gzipped, for local reports such as `scripts/vsDataParity.ts`, read in one
 * read-only snapshot of production's database. Each line is `{ product, rows }` with the rows' fields in camel case, and
 * the last is `{ end, capturedAt }`, when the snapshot was taken.
 */
const file = path.resolve(process.argv[2] ?? 'data-dev/production-lists.ndjson.gz')
const rows = `${file}.rows`
await mkdir(path.dirname(file), { recursive: true })
try {
  await overProductionSsh(
    'query',
    [
      'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;',
      `SELECT json_build_object('capturedAt', now());`,
      ...(Object.keys(KEPT) as (keyof typeof KEPT)[]).flatMap((table) => [
        `SELECT json_build_object('table', '${table}');`,
        `SELECT row_to_json(t) FROM (SELECT ${COLUMNS[table] ?? '*'} FROM ${table}) t;`,
      ]),
      'COMMIT;',
    ].join('\n'),
    rows,
  )
  async function* records() {
    let table: keyof typeof KEPT | undefined
    let capturedAt: string | undefined
    let page: Record<string, unknown>[] = []
    let written = false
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
        table = value.table as keyof typeof KEPT
        written = false
      } else {
        page.push(Object.fromEntries(Object.entries(value).map(([key, field]) => [camel(key), field])))
        if (page.length === PAGE) yield flush()
      }
    }
    yield flush(true)
    if (!capturedAt) throw new Error('The production copy ended early')
    yield `${JSON.stringify({ end: capturedAt, capturedAt })}\n`
  }
  await pipeline(records, createGzip(), createWriteStream(file, { mode: 0o600 }))
  console.log(file)
} finally {
  await rm(rows, { force: true })
}
