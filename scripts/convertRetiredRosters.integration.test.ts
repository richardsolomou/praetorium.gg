import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { savedPickKey } from '../src/core/savedPicks'
import { rosterFromRow } from '../src/server/rosterPersistence'

const directory = path.resolve(process.env.CATALOGUE_DIR ?? 'catalogue-data')
const savedAt = Date.parse('2025-11-24T00:00:00Z')

// A production copy writes a date as SpacetimeDB did, `{ $u64 }`, or as Postgres does, a number or a decimal string.
it.skipIf(!fs.existsSync(path.join(directory, 'editions', 'legacy-profiles')))(
  'gives a list its served translation whichever way the copy writes its save date',
  { timeout: 180_000 },
  () => {
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'convert-retired-'))
    const row = (id: string, date: unknown) => ({
      id,
      userId: 'owner',
      name: id,
      catalogueId: 'legacy-profiles~4029-9237-e8db-af55',
      detachmentId: '[]',
      disposition: null,
      limit: 2000,
      picks: JSON.stringify([{ entryId: 'retired-datasheet', models: 3 }]),
      printedDefaults: true,
      archived: false,
      baseRosterId: null,
      createdAt: date,
      updatedAt: date,
    })
    const rows = [row('spacetime', { $u64: String(savedAt) }), row('number', savedAt), row('decimal', String(savedAt))]
    const list = rosterFromRow({ ...rows[1]!, createdAt: savedAt, updatedAt: savedAt } as unknown as Parameters<typeof rosterFromRow>[0])
    const key = savedPickKey(
      { rulesVersion: catalogueEditionId(rows[1]!.catalogueId)!, catalogueId: list.catalogueId, detachmentIds: list.detachmentIds },
      list.picks[0]!,
    )
    const copy = path.join(temporary, 'copy.ndjson.gz')
    fs.writeFileSync(copy, gzipSync(`${JSON.stringify({ product: 'rosters', rows })}\n${JSON.stringify({ end: true })}\n`))
    const translations = path.join(temporary, 'saved-picks.json')
    fs.writeFileSync(translations, JSON.stringify({ format: 'praetorium.saved-picks.v1', picks: { [key]: { models: {}, options: {} } } }))

    try {
      const output = execFileSync(
        process.execPath,
        [
          '--import',
          import.meta.resolve('tsx'),
          'scripts/convertRetiredRosters.ts',
          directory,
          '--copy',
          copy,
          '--translations',
          translations,
        ],
        { encoding: 'utf8' },
      )
      expect(output).toContain('picks given their served translation: 3')
    } finally {
      fs.rmSync(temporary, { recursive: true })
    }
  },
)
