import fs from 'node:fs'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { ROSTER_CONVERSIONS_MAX, rosterIdRewritesSchema } from '../../src/core/rosterConversions'
import { type AppDatabase, connect, databaseUrl } from '../../src/db/database'
import { rosters as storedRosters } from '../../src/db/schema'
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

/** A stored roster as `backUpRosters` keeps it: every column, its versions as decimal strings. */
const backedUpSchema = z.looseObject({
  id: z.string(),
  userId: z.string(),
  updatedAt: z.string().regex(/^\d+$/),
  catalogueId: z.string(),
  detachmentId: z.string().nullable(),
  borrowedDetachmentId: z.string().nullable(),
  picks: z.string(),
})

/**
 * Writes every column of the stored rosters with these IDs, as `database` holds them now, to a new `file`, one row a line:
 * what `restoreRosters` puts back. It names players and their lists, so it is kept private, never in Git.
 */
export async function backUpRosters(database: AppDatabase, ids: readonly string[], file: string) {
  const rows: (typeof storedRosters.$inferSelect)[] = []
  for (let offset = 0; offset < ids.length; offset += 1_000)
    rows.push(
      ...(await database
        .select()
        .from(storedRosters)
        .where(inArray(storedRosters.id, ids.slice(offset, offset + 1_000)))),
    )
  const line = (row: object) => JSON.stringify(row, (_, value: unknown) => (typeof value === 'bigint' ? value.toString() : value))
  fs.writeFileSync(file, rows.map((row) => `${line(row)}\n`).join(''), { mode: 0o600, flag: 'wx' })
  return rows.length
}

/**
 * Puts back, byte for byte, the book, Detachments, borrowed Detachment and picks of each roster `backUpRosters` kept, where
 * its owner has not saved it since (it holds the same version, which a rewrite keeps), until `stop` says to, between
 * batches of one transaction each. A row saved since keeps that save. It prints and returns the totals.
 */
export async function restoreRosters(database: AppDatabase, file: string, stop: () => string | undefined = () => undefined) {
  const rows = fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => backedUpSchema.parse(JSON.parse(line)))
  const totals = { restored: 0, savedSince: 0, left: rows.length }
  let failure: string | undefined
  for (let offset = 0; offset < rows.length; offset += ROSTER_CONVERSIONS_MAX) {
    failure = stop()
    if (failure) break
    const batch = rows.slice(offset, offset + ROSTER_CONVERSIONS_MAX)
    let restored: number
    try {
      restored = await database.transaction(async (tx) => {
        let written = 0
        for (const { id, userId, updatedAt, catalogueId, detachmentId, borrowedDetachmentId, picks } of batch) {
          const at = and(eq(storedRosters.id, id), eq(storedRosters.userId, userId), eq(storedRosters.updatedAt, BigInt(updatedAt)))
          const set = { catalogueId, detachmentId, borrowedDetachmentId, picks }
          written += (await tx.update(storedRosters).set(set).where(at).returning({ id: storedRosters.id })).length
        }
        return written
      })
    } catch (error) {
      failure = describeFailure(error)
      break
    }
    totals.restored += restored
    totals.savedSince += batch.length - restored
    totals.left -= batch.length
  }
  console.log(`restored: ${totals.restored} put back, ${totals.savedSince} saved since and kept, ${totals.left} not reached`)
  if (failure) console.log(`restore stopped: ${failure}`)
  return { totals, failure }
}
