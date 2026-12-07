import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { ROSTER_CONVERSIONS_MAX, rosterIdRewritesSchema } from '../src/core/rosterConversions'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { callProduct } from '../src/server/product/dispatch'
import type { rosterFromRow } from '../src/server/rosterPersistence'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { connect, databaseUrl } from '../src/db/database'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { u64 } from './lib/productionRosters'
import { type RosterRead, rosterIdCandidateOf, rosterIdRewriteOf } from './lib/rosterIdRewrite'

/**
 * Rewrites every stored roster, variant and archived list holding an ID the edition folds, the retired-ID map or the
 * roster migrations move to the IDs they give it (`rosterIdRewriteOf`, through `currentRosterIds`). A stored roster reads
 * as stored, so this is what gives it the read the maps give: only the book, the Detachments, the borrowed Detachment and
 * each pick's mapped fields change, and the rest of each stored pick stays as stored, unknown fields and key order included.
 *
 * `--copy` reads a local production copy (`scripts/fetchProductionCopy.ts`) and prints counts only, never a list, player
 * or ID: each rewritten list must read, price, check and build exactly as the maps read it, and a second rewrite must change
 * nothing; any failure exits nonzero. A list an unrevealed sealed entry was submitted from is skipped, since its owner
 * would be asked to replace an unchanged sealed list: the copy's sealed events say which are revealed, and
 * `rewrite_roster_ids` checks the reveal again when sending. `--send` then writes the rewrites to
 * `DATABASE_URL` through `rewrite_roster_ids`, 20 lists a transaction, once every batch is built and the gate passes; a
 * list saved since the copy is skipped and keeps its IDs, and the run exits nonzero so a fresh copy checks for any left.
 * A failed batch stops the run and prints counts and the error's class and code alone, since a database error can carry
 * the rows it bound.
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

// The copy's rosters, sealed entries and events can come in any order, so the run reads it whole before it rewrites a list.
const rosters: Record<string, unknown>[] = []
const submitted: { source: string; eventId: string }[] = []
const revealed = new Set<string>()
// A list is a sealed source only through its owner's own entry, as `rewrite_roster_ids` reads it, so the key pairs the two.
const sourceKey = (userId: unknown, rosterId: unknown) => JSON.stringify([userId, rosterId])
const lines = createInterface({ input: fs.createReadStream(path.resolve(values.copy)).pipe(createGunzip()), crlfDelay: Infinity })
for await (const line of lines) {
  if (!line) continue
  const entry = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
  if (entry.product === 'rosters') rosters.push(...(entry.rows ?? []))
  if (entry.product === 'sealedEventEntries')
    for (const row of entry.rows ?? [])
      if (row.rosterId && row.rosterSnapshot)
        submitted.push({ source: sourceKey(row.userId, row.rosterId), eventId: row.eventId as string })
  if (entry.product === 'sealedEvents') for (const row of entry.rows ?? []) if (row.revealedAt != null) revealed.add(row.id as string)
}
// A reveal leaves its entries' `unsealedAt` unset (only an organizer's unseal after it sets that), so the event's reveal is
// what ends the seal, as `rewrite_roster_ids` reads it. A copy without events counts every submitted entry as sealed.
const sealedSources = new Set(submitted.filter((row) => !revealed.has(row.eventId)).map((row) => row.source))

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

// Every batch is built and checked before anything is sent, so a bad payload stops the run before it writes one.
const batches: z.output<typeof rosterIdRewritesSchema>[] = []
for (let offset = 0; offset < rewrites.length; offset += ROSTER_CONVERSIONS_MAX)
  batches.push(rosterIdRewritesSchema.parse(rewrites.slice(offset, offset + ROSTER_CONVERSIONS_MAX)))
for (const [label, value] of [...counts].toSorted(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
console.log(`batches: ${batches.length}`)
console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`)
const failures = [...counts.keys()].filter((label) => /^(READ DIFFERENCE|PRICE DIFFERENCE|CHAIN|EXCEPTION)/.test(label))
if (failures.length) {
  console.log(`gate failed: ${failures.join(', ')}${values.send ? '; nothing sent' : ''}`)
  process.exitCode = 1
} else if (values.send) {
  const totals = { rewritten: 0, sealed: 0, skipped: 0, failed: 0 }
  const sentSchema = z.object({ rewritten: z.number().int().min(0), sealed: z.number().int().min(0), skipped: z.number().int().min(0) })
  // A database error can carry the parameters it bound, which name players and their lists, so only its class and code print.
  const describe = (error: unknown) => {
    const code =
      (error as { code?: unknown; cause?: { code?: unknown } } | null)?.code ??
      (error as { cause?: { code?: unknown } } | null)?.cause?.code
    return `${error instanceof Error ? error.constructor.name : typeof error}${typeof code === 'string' ? ` ${code}` : ''}`
  }
  let failure: string | undefined
  try {
    const database = connect(databaseUrl())
    try {
      for (const [at, rows] of batches.entries()) {
        try {
          // A one-off operator run that changes nothing a read gives, so nothing is published.
          const sent = sentSchema.parse(await callProduct(database, () => {}, 'rewrite_roster_ids', [JSON.stringify(rows)]))
          totals.rewritten += sent.rewritten
          totals.sealed += sent.sealed
          totals.skipped += sent.skipped
        } catch (error) {
          totals.failed += batches.slice(at).reduce((sum, batch) => sum + batch.length, 0)
          failure = describe(error)
          break
        }
      }
    } finally {
      await database.$client.end({ timeout: 5 }).catch(() => {})
    }
  } catch (error) {
    // The connection itself failed: nothing past what was counted went out.
    failure ??= describe(error)
    totals.failed = rewrites.length - totals.rewritten - totals.sealed - totals.skipped
  }
  console.log(
    `sent: ${totals.rewritten} rewritten, ${totals.sealed} skipped as sealed sources, ${totals.skipped} skipped as saved since the copy, ${totals.failed} not sent`,
  )
  if (failure) {
    console.log(`send failed: ${failure}`)
    process.exitCode = 1
  } else if (totals.skipped) {
    // A save that keeps its IDs, such as a visibility change, leaves a list holding them, and only a fresh copy reaches
    // it; a list a run before this one rewrote, or one deleted since, counts as skipped too, and a fresh copy drops it.
    console.log('skipped lists were saved, rewritten or deleted since the copy: dry-run a fresh copy, and send it if any remain')
    process.exitCode = 1
  }
}
