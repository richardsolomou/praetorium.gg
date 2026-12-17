import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { VsPick } from '../../src/core/roster'
import { rosters } from '../../src/db/schema'
import { freshDatabase } from '../../src/db/testDatabase'
import { callProduct } from '../../src/server/product/dispatch'
import { ProductOperator } from '../../src/server/productOperator'
import { backUpRosters, restoreRosters, rewriteBatches } from './rosterRewrites'
import { migratedPicks, rewriteOf } from './savedPickMigration'

describe.skipIf(!process.env.DATABASE_URL)('the saved-pick migration backup', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let directory: string
  beforeAll(async () => {
    fresh = await freshDatabase()
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-pick-backup-'))
  })
  afterAll(async () => {
    fs.rmSync(directory, { recursive: true, force: true })
    await fresh?.close()
  })

  // The send stores Detachments as a JSON list whatever form they had, so only the backup gives a bare ID or none back.
  it('puts back every row the send wrote byte for byte, and keeps a save made since', async () => {
    const store = new ProductOperator(fresh.database)
    const userId = randomUUID()
    const now = Date.now()
    const input = (detachmentId: string | null) => ({
      id: randomUUID(),
      userId,
      name: 'Migrated',
      catalogueId: 'book',
      detachmentId,
      disposition: null,
      limit: 1_000,
      picks: '[{"entryId":"a","choices":{"x":1}},{"entryId":"b"}]',
      prep: null,
      tags: '[]',
      waivedRules: '[]',
      optionalRules: '[]',
      borrowedDetachmentId: null,
      visibility: 'private' as const,
      source: 'editable' as const,
      now,
    })
    const inputs = [input(null), input('bare'), input('["d","e"]'), input('["saved-since"]')]
    for (const each of inputs) await store.saveRoster(each)
    const ids = inputs.map((each) => each.id)
    const rows = () => fresh.database.select().from(rosters).where(inArray(rosters.id, ids)).orderBy(rosters.id)
    const before = await rows()
    const vs = { models: { trooper: 5 } } as unknown as VsPick
    const migrations = before.map((row) => ({
      rosterId: row.id,
      userId: row.userId,
      updatedAt: Number(row.updatedAt),
      catalogueId: row.catalogueId,
      detachmentId: row.detachmentId,
      borrowedDetachmentId: row.borrowedDetachmentId,
      stored: row.picks,
      migrated: migratedPicks(row.picks, new Map([[0, vs]])),
    }))

    const file = path.join(directory, 'backup.ndjson')
    expect(await backUpRosters(fresh.database, ids, file)).toBe(4)
    for (const batch of rewriteBatches(migrations.map(rewriteOf)))
      expect(await callProduct(fresh.database, () => {}, 'rewrite_roster_ids', [JSON.stringify(batch)])).toEqual({
        rewritten: 4,
        sealed: 0,
        skipped: 0,
      })
    const sent = await rows()
    expect(sent.map((row) => row.picks)).toEqual(migrations.map((row) => row.migrated))
    // A save after the send, which a restore of its stored picks would undo.
    const savedSince = { ...inputs[3]!, name: 'Saved since', picks: '[{"entryId":"c"}]', now: now + 1 }
    await store.saveRoster(savedSince)

    const { totals } = await restoreRosters(fresh.database, file)
    expect(totals).toEqual({ restored: 3, savedSince: 1, left: 0 })
    const after = await rows()
    expect(after.filter((row) => row.id !== savedSince.id)).toEqual(before.filter((row) => row.id !== savedSince.id))
    expect(after.find((row) => row.id === savedSince.id)).toMatchObject({ name: 'Saved since', picks: savedSince.picks })
  })
})
