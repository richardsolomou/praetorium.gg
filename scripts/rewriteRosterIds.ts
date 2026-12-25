import path from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import type { rosterIdRewritesSchema } from '../src/core/rosterConversions'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import type { rosterFromRow } from '../src/server/rosterPersistence'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { u64 } from './lib/productionRosters'
import { type RosterRead, rosterIdCandidateOf, rosterIdRewriteOf } from './lib/rosterIdRewrite'
import { copyRosters, rewriteBatches, sendRewrites, sourceKey } from './lib/rosterRewrites'

/**
 * Rewrites every stored roster holding an ID the maps move (`rosterIdRewriteOf`), keeping the rest of each stored pick as it is.
 * `--copy` checks a local production copy and prints counts only, exiting non-zero on any failure; `--send` writes once the
 * whole gate passes. It skips lists saved since the copy, then exits non-zero so it runs again on a fresh one, and lists
 * submitted to an unrevealed sealed event, whose owner would be asked to replace an unchanged list.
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

type Row = Parameters<typeof rosterFromRow>[0]

const priced = (list: RosterRead) => {
  const loaded = editions.catalogueFor(list.catalogueId)
  const price = loaded && calculateRosterPrice(savedRosterPriceInput(list), loaded, editions.rulesFor(list.catalogueId))
  return price ? JSON.stringify({ points: price.points, errors: price.errors, units: price.units }) : 'unpriced'
}

const counts = new Map<string, number>()
const count = (label: string) => counts.set(label, (counts.get(label) ?? 0) + 1)

const { rosters, sealedSources } = await copyRosters(path.resolve(values.copy))

const rewrites: z.input<typeof rosterIdRewritesSchema> = []
for (const raw of rosters) {
  try {
    const row = { ...raw, createdAt: u64(raw.createdAt), updatedAt: u64(raw.updatedAt) } as unknown as Row
    count('lists')
    // A row is chosen and a sealed source set aside before anything is priced, so neither can fail the gate.
    const candidate = rosterIdCandidateOf(row)
    if (!candidate) continue
    if (sealedSources.has(sourceKey(row.userId, row.id))) {
      count('sealed source, skipped')
      continue
    }
    const found = rosterIdRewriteOf(row, candidate, priced)
    const { rewritten, fields, failures } = found
    count(`rewritten: ${row.archived ? 'archived' : row.baseRosterId ? 'variant' : 'roster'}`)
    for (const field of fields) count(`rewritten field: ${field}`)
    for (const failure of failures) count(failure)
    rewrites.push({
      rosterId: row.id,
      userId: row.userId,
      updatedAt: row.updatedAt,
      read: {
        catalogueId: row.catalogueId,
        detachmentId: row.detachmentId,
        borrowedDetachmentId: row.borrowedDetachmentId,
        picks: row.picks,
      },
      catalogueId: rewritten.catalogueId,
      detachmentIds: found.target.detachmentIds,
      borrowedDetachmentId: rewritten.borrowedDetachmentId,
      picks: rewritten.picks,
    })
  } catch {
    count('EXCEPTION: a list did not read')
  }
}

const batches = rewriteBatches(rewrites)
for (const [label, value] of [...counts].toSorted(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
console.log(`batches: ${batches.length}`)
console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`)
const failures = [...counts.keys()].filter((label) => /^(READ DIFFERENCE|PRICE DIFFERENCE|CHAIN|EXCEPTION)/.test(label))
if (failures.length) {
  console.log(`gate failed: ${failures.join(', ')}${values.send ? '; nothing sent' : ''}`)
  process.exitCode = 1
} else if (values.send) {
  const { totals, failure } = await sendRewrites(batches)
  if (failure) process.exitCode = 1
  else if (totals.skipped) {
    // A save that keeps its IDs, such as a visibility change, leaves a list holding them: only a fresh copy reaches it.
    console.log('lists saved since the copy still hold their IDs: fetch a fresh copy and run again')
    process.exitCode = 1
  }
}
