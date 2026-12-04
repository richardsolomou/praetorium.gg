import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { ROSTER_CONVERSIONS_MAX, rosterIdRewritesSchema } from '../src/core/rosterConversions'
import type { RosterPick } from '../src/core/roster'
import { flooredPicks } from '../src/core/printedDefaults'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { callProduct } from '../src/server/product/dispatch'
import { detachmentIds, rosterFromRow } from '../src/server/rosterPersistence'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { connect, databaseUrl } from '../src/db/database'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { u64 } from './lib/productionRosters'

/**
 * Rewrites every stored roster, variant and archived list whose read moves an ID (the edition folds, the retired-ID map
 * and the roster migrations) to the IDs that read gives, so nothing a read of it gives changes. `--copy` rewrites a local
 * production copy (`scripts/fetchProductionCopy.ts`) in memory and prints counts only, never a list, player or ID: each
 * rewritten list must read, price, check and build exactly as before, and a second rewrite must change nothing. `--send`
 * then writes the rewrites to `DATABASE_URL` through `rewrite_roster_ids`, 20 lists a transaction; a list saved since the
 * copy is skipped and keeps its IDs, for the next run.
 *
 *   pnpm exec tsx scripts/rewriteRosterIds.ts [catalogue directory] --copy data-dev/production-lists.ndjson.gz
 *   DATABASE_URL=… pnpm exec tsx scripts/rewriteRosterIds.ts [catalogue directory] --copy … --send
 */
const { values, positionals } = parseArgs({ options: { copy: { type: 'string' }, send: { type: 'boolean' } }, allowPositionals: true })
if (!values.copy) throw new Error('Usage: rewriteRosterIds.ts [catalogue directory] --copy <production copy> [--send]')
const started = Date.now()
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const { catalogue, rules } = loadSnapshot(directory)
const editions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
)
type Read = ReturnType<typeof rosterFromRow>
const priced = (list: Read) => {
  const loaded = editions.catalogueFor(list.catalogueId)
  const price = loaded && calculateRosterPrice(savedRosterPriceInput(list), loaded, editions.rulesFor(list.catalogueId))
  return price && JSON.stringify({ points: price.points, errors: price.errors, units: price.units })
}
const ids = (list: Pick<Read, 'catalogueId' | 'detachmentIds' | 'borrowedDetachmentId' | 'picks'>) =>
  JSON.stringify([list.catalogueId, list.detachmentIds, list.borrowedDetachmentId ?? null, list.picks])

const rewrites: z.input<typeof rosterIdRewritesSchema> = []
const counts = new Map<string, number>()
const count = (label: string) => counts.set(label, (counts.get(label) ?? 0) + 1)

const lines = createInterface({ input: fs.createReadStream(path.resolve(values.copy)).pipe(createGunzip()), crlfDelay: Infinity })
for await (const line of lines) {
  if (!line) continue
  const entry = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
  if (entry.product !== 'rosters') continue
  for (const raw of entry.rows ?? []) {
    try {
      const row = { ...raw, createdAt: u64(raw.createdAt), updatedAt: u64(raw.updatedAt) } as unknown as Parameters<typeof rosterFromRow>[0]
      count('lists')
      const read = rosterFromRow(row)
      // A read that moves no ID needs no rewrite: what it changes, as a row saved before printed defaults, it changes alike.
      const stored = JSON.parse(row.picks) as RosterPick[]
      const unmoved = {
        catalogueId: row.catalogueId,
        detachmentIds: detachmentIds(row.detachmentId),
        borrowedDetachmentId: row.borrowedDetachmentId,
        picks: row.printedDefaults ? stored : flooredPicks(stored),
      }
      if (ids(read) === ids(unmoved)) continue
      const kind = row.archived ? 'archived' : row.baseRosterId ? 'variant' : 'roster'
      count(`rewritten: ${kind}`)
      if (read.catalogueId !== unmoved.catalogueId) count('rewritten field: book')
      if (JSON.stringify(read.detachmentIds) !== JSON.stringify(unmoved.detachmentIds)) count('rewritten field: Detachments')
      if ((read.borrowedDetachmentId ?? null) !== (unmoved.borrowedDetachmentId ?? null)) count('rewritten field: borrowed Detachment')
      if (JSON.stringify(read.picks) !== JSON.stringify(unmoved.picks)) count('rewritten field: picks')
      const rewritten = {
        ...row,
        catalogueId: read.catalogueId,
        detachmentId: JSON.stringify(read.detachmentIds),
        borrowedDetachmentId: read.borrowedDetachmentId ?? null,
        picks: JSON.stringify(read.picks),
        printedDefaults: true,
      }
      const reread = rosterFromRow(rewritten)
      if (JSON.stringify(reread) !== JSON.stringify(read)) count('READ DIFFERENCE: the rewritten row reads otherwise')
      if (priced(reread) !== priced(read)) count('PRICE DIFFERENCE: the rewritten row prices, checks or builds otherwise')
      // The rewritten row must read as the IDs it now stores: one a map moves again would need a second run.
      if (ids(reread) !== ids(read)) count('CHAIN: a rewritten ID reads as another')
      rewrites.push({
        rosterId: row.id,
        userId: row.userId,
        updatedAt: row.updatedAt,
        read: { catalogueId: row.catalogueId, detachmentId: row.detachmentId, picks: row.picks },
        catalogueId: rewritten.catalogueId,
        detachmentIds: read.detachmentIds,
        borrowedDetachmentId: rewritten.borrowedDetachmentId,
        picks: rewritten.picks,
      })
    } catch {
      count('EXCEPTION: a list did not read')
    }
  }
}
for (const [label, value] of [...counts].toSorted(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`)

if (values.send) {
  const blocking = [...counts.keys()].filter((label) => /^(READ DIFFERENCE|PRICE DIFFERENCE|CHAIN|EXCEPTION)/.test(label))
  if (blocking.length) throw new Error(`Not sending: ${blocking.join(', ')}`)
  const database = connect(databaseUrl())
  const totals = { rewritten: 0, skipped: 0 }
  const sentSchema = z.object({ rewritten: z.number().int().min(0), skipped: z.number().int().min(0) })
  try {
    for (let offset = 0; offset < rewrites.length; offset += ROSTER_CONVERSIONS_MAX) {
      const rows = rosterIdRewritesSchema.parse(rewrites.slice(offset, offset + ROSTER_CONVERSIONS_MAX))
      // A one-off operator run that changes nothing a read gives, so nothing is published.
      const sent = sentSchema.parse(await callProduct(database, () => {}, 'rewrite_roster_ids', [JSON.stringify(rows)]))
      totals.rewritten += sent.rewritten
      totals.skipped += sent.skipped
    }
  } finally {
    await database.$client.end({ timeout: 5 })
  }
  console.log(`sent: ${totals.rewritten} rewritten, ${totals.skipped} skipped as saved since the copy`)
}
