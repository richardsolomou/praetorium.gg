import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { keptTables, seatedTables, writeListCopy } from './productionListCopy'

const directories: string[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

/** `listCopyQuery`'s output as `psql -qAt` prints it, written to a file, and the copy `writeListCopy` makes of it. */
async function copyOf(lines: unknown[], tables = keptTables()) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'list-copy-'))
  directories.push(directory)
  const rows = path.join(directory, 'rows')
  const file = path.join(directory, 'copy.ndjson.gz')
  fs.writeFileSync(rows, lines.map((line) => JSON.stringify(line)).join('\n'))
  await writeListCopy(rows, file, tables)
  return gunzipSync(fs.readFileSync(file))
    .toString()
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>)
}

const capturedAt = '2026-12-22T10:00:00+00:00'
const tableLines = (rowsOf: (table: string) => unknown[]) => keptTables().flatMap((table) => [{ table }, ...rowsOf(table)])

describe('the list copy written from a local psql', () => {
  it('writes every kept table, one with no rows too, and ends with the snapshot time', async () => {
    const copy = await copyOf([{ capturedAt }, ...tableLines((table) => (table === 'rosters' ? [{ id: 'r', catalogue_id: 'c' }] : []))])
    expect(copy.at(0)).toEqual({ product: 'rosters', rows: [{ id: 'r', catalogueId: 'c' }] })
    expect(copy.slice(0, -1).map((line) => line.product)).toHaveLength(keptTables().length)
    expect(copy.at(-1)).toEqual({ end: '2026-12-22T10:00:00.000Z', capturedAt: '2026-12-22T10:00:00.000Z' })
  })

  // psql killed or a disk filled partway: a copy missing a table would hold fewer lists, and both gate runs read it.
  it('refuses output that stops before every kept table', async () => {
    const lines = [{ capturedAt }, ...tableLines(() => [])]
    await expect(copyOf(lines.slice(0, -1))).rejects.toThrow()
    // A copy read over SSH also needs its last table, the seats.
    await expect(copyOf(lines, seatedTables())).rejects.toThrow('ended early')
  })
})

// `vs-data-verdicts.yml` restores the tables `--tables` prints whole, and `battle_users` holds guests' names.
it('keeps battle seats out of the forms CI calls', async () => {
  const printed = await Promise.all(
    ['--tables', '--query'].map((form) =>
      promisify(execFile)(process.execPath, ['--import', 'tsx', 'scripts/fetchProductionCopy.ts', form]),
    ),
  )
  for (const { stdout } of printed) {
    expect(stdout).toContain('rosters')
    expect(stdout).not.toContain('battle_users')
  }
}, 30_000)
