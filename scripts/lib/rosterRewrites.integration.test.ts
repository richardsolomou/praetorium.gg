import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { detachmentIds } from '../../src/core/savedRoster'
import { rosters, sealedEventEntries, sealedEvents } from '../../src/db/schema'
import { freshDatabase } from '../../src/db/testDatabase'
import { callProduct } from '../../src/server/product/dispatch'
import { ProductOperator } from '../../src/server/productOperator'
import { backUpRosters, restoreRosters, rewriteBatches } from './rosterRewrites'

type Migration = {
  rosterId: string
  userId: string
  updatedAt: number
  catalogueId: string
  detachmentId: string | null
  borrowedDetachmentId: string | null
  stored: string
  migrated: string
}
/** A migrated row as `rewrite_roster_ids` takes it: written only while the row still holds what was read. */
const rewriteOf = ({ stored, migrated, detachmentId, ...row }: Migration) => ({
  rosterId: row.rosterId,
  userId: row.userId,
  updatedAt: row.updatedAt,
  read: { catalogueId: row.catalogueId, detachmentId, borrowedDetachmentId: row.borrowedDetachmentId, picks: stored },
  catalogueId: row.catalogueId,
  detachmentIds: detachmentIds(detachmentId),
  borrowedDetachmentId: row.borrowedDetachmentId,
  picks: migrated,
})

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
  it('puts back every row still as the send wrote it byte for byte, and keeps later writes and sealed sources', async () => {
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
    const inputs = [input(null), input('bare'), input('["d","e"]'), input('["saved-since"]'), input('["rewritten"]'), input('["sealed"]')]
    for (const each of inputs) await store.saveRoster(each)
    const ids = inputs.map((each) => each.id)
    const rows = () => fresh.database.select().from(rosters).where(inArray(rosters.id, ids)).orderBy(rosters.id)
    const before = await rows()
    const migrations = before.map((row) => ({
      rosterId: row.id,
      userId: row.userId,
      updatedAt: Number(row.updatedAt),
      catalogueId: row.catalogueId,
      detachmentId: row.detachmentId,
      borrowedDetachmentId: row.borrowedDetachmentId,
      stored: row.picks,
      migrated: JSON.stringify(
        (JSON.parse(row.picks) as object[]).map((pick, at) => (at ? pick : { ...pick, vs: { models: { trooper: 5 } } })),
      ),
    }))

    const file = path.join(directory, 'backup.ndjson')
    const batches = rewriteBatches(migrations.map(rewriteOf))
    expect(await backUpRosters(fresh.database, batches.flat(), file)).toBe(6)
    for (const batch of batches)
      expect(await callProduct(fresh.database, () => {}, 'rewrite_roster_ids', [JSON.stringify(batch)])).toEqual({
        rewritten: 6,
        sealed: 0,
        skipped: 0,
      })
    const sent = await rows()
    expect(sent.map((row) => row.picks)).toEqual(migrations.map((row) => row.migrated))
    // Writes after the send that a restore must not undo: a player's save, a version-keeping rewrite, and an entry sealed
    // from a list.
    const savedSince = { ...inputs[3]!, name: 'Saved since', picks: '[{"entryId":"c"}]', now: now + 1 }
    await store.saveRoster(savedSince)
    const rewrittenPicks = '[{"entryId":"rewritten"}]'
    await fresh.database.update(rosters).set({ picks: rewrittenPicks }).where(eq(rosters.id, inputs[4]!.id))
    const eventId = randomUUID()
    await fresh.database.insert(sealedEvents).values({ id: eventId, token: randomUUID(), createdAt: BigInt(now) })
    await fresh.database.insert(sealedEventEntries).values({
      key: randomUUID(),
      eventId,
      userId,
      status: 'joined',
      joinedAt: BigInt(now),
      rosterId: inputs[5]!.id,
      rosterSnapshot: '{}',
    })
    const keptIds = new Set<string>(ids.slice(3))
    const kept = (await rows()).filter((row) => keptIds.has(row.id))

    const { totals } = await restoreRosters(fresh.database, file)
    expect(totals).toEqual({ restored: 3, changed: 2, sealed: 1, left: 0 })
    const after = await rows()
    expect(after.filter((row) => !keptIds.has(row.id))).toEqual(before.filter((row) => !keptIds.has(row.id)))
    expect(after.filter((row) => keptIds.has(row.id))).toEqual(kept)
  })
})
