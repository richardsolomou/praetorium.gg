import fs from 'node:fs'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { z } from 'zod'
import { ROSTER_CONVERSIONS_MAX, rosterIdRewritesSchema } from '../../src/core/rosterConversions'
import { type AppDatabase, connect, databaseUrl } from '../../src/db/database'
import { sealedEventEntries, sealedEvents, rosters as storedRosters } from '../../src/db/schema'
import { callProduct } from '../../src/server/product/dispatch'

/** A list is a sealed source only through its owner's own entry, as `rewrite_roster_ids` reads it, so the key pairs the two. */
export const sourceKey = (userId: unknown, rosterId: unknown) => JSON.stringify([userId, rosterId])

/**
 * A local production copy's stored roster rows, as stored, and the rosters an entry of a sealed event not yet revealed was
 * submitted from (by `sourceKey`), which `rewrite_roster_ids` never writes. The copy's rosters, entries and events can
 * come in any order, so it is read whole.
 */
export async function copyRosters(file: string) {
  const rosters: Record<string, unknown>[] = []
  const submitted: { source: string; eventId: string }[] = []
  const revealed = new Set<string>()
  for await (const line of createInterface({ input: fs.createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })) {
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
  return { rosters, sealedSources: new Set(submitted.filter((row) => !revealed.has(row.eventId)).map((row) => row.source)) }
}

/** Rewrites as `rewrite_roster_ids` batches, every one checked before any is sent, so a bad one stops a run before it writes. */
export function rewriteBatches(rewrites: z.input<typeof rosterIdRewritesSchema>) {
  const batches: z.output<typeof rosterIdRewritesSchema>[] = []
  for (let offset = 0; offset < rewrites.length; offset += ROSTER_CONVERSIONS_MAX)
    batches.push(rosterIdRewritesSchema.parse(rewrites.slice(offset, offset + ROSTER_CONVERSIONS_MAX)))
  return batches
}

/** A database error can carry the parameters it bound, which name players and their lists, so only its class and code print. */
export const describeFailure = (error: unknown) => {
  const code =
    (error as { code?: unknown; cause?: { code?: unknown } } | null)?.code ?? (error as { cause?: { code?: unknown } } | null)?.cause?.code
  return `${error instanceof Error ? error.constructor.name : typeof error}${typeof code === 'string' ? ` ${code}` : ''}`
}

/**
 * Sends batches to `DATABASE_URL` through `rewrite_roster_ids`, one transaction each, until one fails or, between batches,
 * `stop` says to, and prints what was sent. It returns the totals and why it stopped short, if it did.
 */
export async function sendRewrites(
  batches: readonly z.output<typeof rosterIdRewritesSchema>[],
  stop: () => string | undefined = () => undefined,
) {
  const totals = { rewritten: 0, sealed: 0, skipped: 0, failed: 0 }
  const sentSchema = z.object({ rewritten: z.number().int().min(0), sealed: z.number().int().min(0), skipped: z.number().int().min(0) })
  const total = batches.reduce((sum, batch) => sum + batch.length, 0)
  let failure: string | undefined
  try {
    const database = connect(databaseUrl())
    try {
      for (const rows of batches) {
        failure = stop()
        if (failure) break
        try {
          // A one-off operator run whose rows read as before (each script's gate checks it), so nothing is published.
          const sent = sentSchema.parse(await callProduct(database, () => {}, 'rewrite_roster_ids', [JSON.stringify(rows)]))
          totals.rewritten += sent.rewritten
          totals.sealed += sent.sealed
          totals.skipped += sent.skipped
        } catch (error) {
          failure = describeFailure(error)
          break
        }
      }
    } finally {
      await database.$client.end({ timeout: 5 }).catch(() => {})
    }
  } catch (error) {
    // The connection itself failed: nothing past what was counted went out.
    failure ??= describeFailure(error)
  }
  totals.failed = total - totals.rewritten - totals.sealed - totals.skipped
  console.log(
    `sent: ${totals.rewritten} rewritten, ${totals.sealed} skipped as sealed sources, ${totals.skipped} skipped as saved since the copy, ${totals.failed} not sent`,
  )
  if (failure) console.log(`send stopped: ${failure}`)
  return { totals, failure }
}

/** What `rewrite_roster_ids` stores of a rewrite: its Detachments as a JSON list (`rewriteRosterIds`). */
const writtenBy = (rewrite: z.output<typeof rosterIdRewritesSchema>[number]) => ({
  catalogueId: rewrite.catalogueId,
  detachmentId: JSON.stringify(rewrite.detachmentIds),
  borrowedDetachmentId: rewrite.borrowedDetachmentId,
  picks: rewrite.picks,
})

/** A roster as `backUpRosters` keeps it: every column as stored, versions as decimal strings, and what the send writes. */
const backedUpSchema = z.strictObject({
  row: z.looseObject({
    id: z.string(),
    userId: z.string(),
    updatedAt: z.string().regex(/^\d+$/),
    catalogueId: z.string(),
    detachmentId: z.string().nullable(),
    borrowedDetachmentId: z.string().nullable(),
    picks: z.string(),
  }),
  sent: z.strictObject({
    catalogueId: z.string(),
    detachmentId: z.string(),
    borrowedDetachmentId: z.string().nullable(),
    picks: z.string(),
  }),
})

/**
 * Writes every column of each roster these rewrites name, as `database` holds it now, with what the rewrite would store,
 * to a new `file`, one roster a line: what `restoreRosters` puts back. It names players and their lists, so it is kept
 * private, never in Git.
 */
export async function backUpRosters(database: AppDatabase, rewrites: z.output<typeof rosterIdRewritesSchema>, file: string) {
  const sent = new Map(rewrites.map((rewrite) => [rewrite.rosterId, writtenBy(rewrite)]))
  const ids = [...sent.keys()]
  const rows: (typeof storedRosters.$inferSelect)[] = []
  for (let offset = 0; offset < ids.length; offset += 1_000)
    rows.push(
      ...(await database
        .select()
        .from(storedRosters)
        .where(inArray(storedRosters.id, ids.slice(offset, offset + 1_000)))),
    )
  const line = (row: (typeof rows)[number]) =>
    JSON.stringify({ row, sent: sent.get(row.id) }, (_, value: unknown) => (typeof value === 'bigint' ? value.toString() : value))
  fs.writeFileSync(file, rows.map((row) => `${line(row)}\n`).join(''), { mode: 0o600, flag: 'wx' })
  return rows.length
}

/**
 * Puts back, byte for byte, the book, Detachments, borrowed Detachment and picks of each roster `backUpRosters` kept, but
 * only where the row still holds, at the same version, exactly what the send wrote, and is not the list an unrevealed
 * sealed entry was submitted from, as `rewrite_roster_ids` refuses; any other row keeps what it holds. It runs until
 * `stop` says to, between batches of one transaction each, and prints and returns the totals.
 */
export async function restoreRosters(database: AppDatabase, file: string, stop: () => string | undefined = () => undefined) {
  const lines = fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => backedUpSchema.parse(JSON.parse(line)))
  const totals = { restored: 0, changed: 0, sealed: 0, left: lines.length }
  const nullable = (column: AnyPgColumn, value: string | null) => (value === null ? isNull(column) : eq(column, value))
  let failure: string | undefined
  for (let offset = 0; offset < lines.length; offset += ROSTER_CONVERSIONS_MAX) {
    failure = stop()
    if (failure) break
    const batch = lines.slice(offset, offset + ROSTER_CONVERSIONS_MAX)
    try {
      const counted = await database.transaction(async (tx) => {
        const batchTotals = { restored: 0, changed: 0, sealed: 0 }
        for (const { row, sent } of batch) {
          const sealed = await tx
            .select({ key: sealedEventEntries.key })
            .from(sealedEventEntries)
            .innerJoin(sealedEvents, eq(sealedEvents.id, sealedEventEntries.eventId))
            .where(
              and(
                eq(sealedEventEntries.userId, row.userId),
                eq(sealedEventEntries.rosterId, row.id),
                isNotNull(sealedEventEntries.rosterSnapshot),
                isNull(sealedEvents.revealedAt),
              ),
            )
            .limit(1)
          if (sealed.length) {
            batchTotals.sealed++
            continue
          }
          const asSent = and(
            eq(storedRosters.id, row.id),
            eq(storedRosters.userId, row.userId),
            eq(storedRosters.updatedAt, BigInt(row.updatedAt)),
            eq(storedRosters.catalogueId, sent.catalogueId),
            eq(storedRosters.detachmentId, sent.detachmentId),
            nullable(storedRosters.borrowedDetachmentId, sent.borrowedDetachmentId),
            eq(storedRosters.picks, sent.picks),
          )
          const { catalogueId, detachmentId, borrowedDetachmentId, picks } = row
          const set = { catalogueId, detachmentId, borrowedDetachmentId, picks }
          const written = (await tx.update(storedRosters).set(set).where(asSent).returning({ id: storedRosters.id })).length
          if (written) batchTotals.restored++
          else batchTotals.changed++
        }
        return batchTotals
      })
      totals.restored += counted.restored
      totals.changed += counted.changed
      totals.sealed += counted.sealed
      totals.left -= batch.length
    } catch (error) {
      failure = describeFailure(error)
      break
    }
  }
  console.log(
    `restored: ${totals.restored} put back, ${totals.changed} not as the send wrote them and kept, ${totals.sealed} sealed sources kept, ${totals.left} not reached`,
  )
  if (failure) console.log(`restore stopped: ${failure}`)
  return { totals, failure }
}
