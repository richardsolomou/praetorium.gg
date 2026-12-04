import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { ROSTER_CONVERSIONS_MAX, rosterIdRewritesSchema } from '../src/core/rosterConversions'
import type { RosterPick } from '../src/core/roster'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { callProduct } from '../src/server/product/dispatch'
import { detachmentIds, rosterFromRow } from '../src/server/rosterPersistence'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { connect, databaseUrl } from '../src/db/database'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { u64 } from './lib/productionRosters'

/**
 * Rewrites every stored roster, variant and archived list whose read moves an ID (the edition folds, the retired-ID map
 * and the roster migrations) to the IDs that read gives, so nothing a read of it gives changes: only the book, the
 * Detachments, the borrowed Detachment and each pick's mapped fields (`MAPPED`) change, and the rest of each stored pick
 * stays as stored, unknown fields and key order included.
 *
 * `--copy` reads a local production copy (`scripts/fetchProductionCopy.ts`) and prints counts only, never a list, player
 * or ID: each rewritten list must read, price, check and build exactly as before, and a second rewrite must change
 * nothing; any failure exits nonzero. A list an unrevealed sealed entry was submitted from is skipped, since its owner
 * would be asked to replace an unchanged sealed list; the copy holds no reveals, so it skips the source of every entry
 * still sealed, and `rewrite_roster_ids` checks the reveal itself when sending. `--send` then writes the rewrites to
 * `DATABASE_URL` through `rewrite_roster_ids`, 20 lists a transaction, once every batch is built and the gate passes; a
 * list saved since the copy is skipped and keeps its IDs, for the next run. A failed batch stops the run and prints
 * counts and the error's class and code alone, since a database error can carry the rows it bound.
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

/** The fields of a pick the ID maps move: its allied book, datasheet, choices, spreads and toggles. */
const MAPPED = ['catalogueId', 'entryId', 'choices', 'spreads', 'toggles'] as const
type Row = Parameters<typeof rosterFromRow>[0]
type Read = ReturnType<typeof rosterFromRow>

/** A stored pick with its mapped fields taken from its read; every other field, and the order they are stored in, stays. */
function withMappedFields(stored: Record<string, unknown>, read: RosterPick) {
  const next = { ...stored }
  for (const field of MAPPED) {
    const value = read[field]
    if (value === undefined) delete next[field]
    else if (JSON.stringify(next[field]) !== JSON.stringify(value)) next[field] = value
  }
  return next
}

const mapped = (pick: RosterPick) => JSON.stringify(MAPPED.map((field) => pick[field] ?? null))

/** Whether a stored row's read moves one of its IDs, comparing the mapped fields alone. */
function moves(row: Row, read: Read) {
  const stored = JSON.parse(row.picks) as RosterPick[]
  return (
    read.catalogueId !== row.catalogueId ||
    JSON.stringify(read.detachmentIds) !== JSON.stringify(detachmentIds(row.detachmentId)) ||
    (read.borrowedDetachmentId ?? null) !== (row.borrowedDetachmentId ?? null) ||
    read.picks.length !== stored.length ||
    read.picks.some((pick, at) => mapped(pick) !== mapped(stored[at]!))
  )
}

const priced = (list: Read) => {
  const loaded = editions.catalogueFor(list.catalogueId)
  const price = loaded && calculateRosterPrice(savedRosterPriceInput(list), loaded, editions.rulesFor(list.catalogueId))
  return price && JSON.stringify({ points: price.points, errors: price.errors, units: price.units })
}

const counts = new Map<string, number>()
const count = (label: string) => counts.set(label, (counts.get(label) ?? 0) + 1)

// The copy's rosters and sealed entries can come in any order, so the run reads it whole before it rewrites a list.
const rosters: Record<string, unknown>[] = []
const sealedSources = new Set<string>()
const lines = createInterface({ input: fs.createReadStream(path.resolve(values.copy)).pipe(createGunzip()), crlfDelay: Infinity })
for await (const line of lines) {
  if (!line) continue
  const entry = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
  if (entry.product === 'rosters') rosters.push(...(entry.rows ?? []))
  if (entry.product === 'sealedEventEntries')
    for (const row of entry.rows ?? []) if (row.rosterId && row.rosterSnapshot && !row.unsealedAt) sealedSources.add(row.rosterId as string)
}

const rewrites: z.input<typeof rosterIdRewritesSchema> = []
for (const raw of rosters) {
  try {
    const row = { ...raw, createdAt: u64(raw.createdAt), updatedAt: u64(raw.updatedAt) } as unknown as Row
    count('lists')
    const read = rosterFromRow(row)
    if (!moves(row, read)) continue
    if (sealedSources.has(row.id)) {
      count('sealed source, skipped')
      continue
    }
    const kind = row.archived ? 'archived' : row.baseRosterId ? 'variant' : 'roster'
    count(`rewritten: ${kind}`)
    const stored = JSON.parse(row.picks) as Record<string, unknown>[]
    if (read.catalogueId !== row.catalogueId) count('rewritten field: book')
    if (JSON.stringify(read.detachmentIds) !== JSON.stringify(detachmentIds(row.detachmentId))) count('rewritten field: Detachments')
    if ((read.borrowedDetachmentId ?? null) !== (row.borrowedDetachmentId ?? null)) count('rewritten field: borrowed Detachment')
    if (read.picks.some((pick, at) => mapped(pick) !== mapped(stored[at] as RosterPick))) count('rewritten field: picks')
    const rewritten: Row = {
      ...row,
      catalogueId: read.catalogueId,
      detachmentId: JSON.stringify(read.detachmentIds),
      borrowedDetachmentId: read.borrowedDetachmentId ?? null,
      picks: JSON.stringify(stored.map((pick, at) => withMappedFields(pick, read.picks[at]!))),
    }
    const reread = rosterFromRow(rewritten)
    if (JSON.stringify(reread) !== JSON.stringify(read)) count('READ DIFFERENCE: the rewritten row reads otherwise')
    if (priced(reread) !== priced(read)) count('PRICE DIFFERENCE: the rewritten row prices, checks or builds otherwise')
    // The rewritten row must read as the IDs it now stores: one a map moves again would need a second run.
    if (moves(rewritten, reread)) count('CHAIN: a rewritten ID reads as another')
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
      detachmentIds: read.detachmentIds,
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
  }
}
