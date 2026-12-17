import fs from 'node:fs'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { z } from 'zod'
import { ROSTER_CONVERSIONS_MAX, rosterIdRewritesSchema } from '../../src/core/rosterConversions'
import { connect, databaseUrl } from '../../src/db/database'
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
  // A database error can carry the parameters it bound, which name players and their lists, so only its class and code print.
  const describe = (error: unknown) => {
    const code =
      (error as { code?: unknown; cause?: { code?: unknown } } | null)?.code ??
      (error as { cause?: { code?: unknown } } | null)?.cause?.code
    return `${error instanceof Error ? error.constructor.name : typeof error}${typeof code === 'string' ? ` ${code}` : ''}`
  }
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
  }
  totals.failed = total - totals.rewritten - totals.sealed - totals.skipped
  console.log(
    `sent: ${totals.rewritten} rewritten, ${totals.sealed} skipped as sealed sources, ${totals.skipped} skipped as saved since the copy, ${totals.failed} not sent`,
  )
  if (failure) console.log(`send stopped: ${failure}`)
  return { totals, failure }
}
