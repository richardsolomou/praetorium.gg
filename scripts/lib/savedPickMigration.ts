import { z } from 'zod'
import type { VsPick } from '../../src/core/roster'
import type { rosterIdRewritesSchema } from '../../src/core/rosterConversions'
import { detachmentIds } from '../../src/core/savedRoster'

/**
 * One stored roster the saved-pick migration (`scripts/migrateSavedPicks.ts`) writes: its row as the copy read it, its
 * picks as stored, and as migrated. It names a list and a player, so a file of them stays in `data-dev`.
 */
export const migrationSchema = z.strictObject({
  rosterId: z.string(),
  userId: z.string(),
  updatedAt: z.number().int().nonnegative(),
  catalogueId: z.string(),
  detachmentId: z.string().nullable(),
  borrowedDetachmentId: z.string().nullable(),
  stored: z.string(),
  migrated: z.string(),
})
export type Migration = z.infer<typeof migrationSchema>

/**
 * A migration as the `rewrite_roster_ids` row that makes it (`from` its stored picks) or puts it back (`from` its migrated
 * ones): written only while the row still holds `from` at the same version, and keeping its book and Detachments.
 */
export const rewriteOf = (row: Migration, from: 'stored' | 'migrated'): z.input<typeof rosterIdRewritesSchema>[number] => ({
  rosterId: row.rosterId,
  userId: row.userId,
  updatedAt: row.updatedAt,
  read: { catalogueId: row.catalogueId, detachmentId: row.detachmentId, borrowedDetachmentId: row.borrowedDetachmentId, picks: row[from] },
  catalogueId: row.catalogueId,
  detachmentIds: detachmentIds(row.detachmentId),
  borrowedDetachmentId: row.borrowedDetachmentId,
  picks: row[from === 'stored' ? 'migrated' : 'stored'],
})

/** The stored picks with each migrated one's `vs` added, every other field, and the order they are stored in, kept. */
export const migratedPicks = (stored: string, found: ReadonlyMap<number, VsPick>) =>
  JSON.stringify(
    (JSON.parse(stored) as Record<string, unknown>[]).map((pick, at) => (found.has(at) ? { ...pick, vs: found.get(at) } : pick)),
  )

/** Fields that only name what a player reads, which a VS pick names by its VS Data IDs and a catalogue pick by BSData's. */
const IDENTITY = new Set(['id', 'slug', 'referenceRoute'])

/** What a player reads of a value: without the IDs and routes that only name it, and with every list in one order. */
export function shown(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shown).toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  if (!value || typeof value !== 'object') return value ?? null
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, inner]) => !IDENTITY.has(key) && inner !== undefined)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([key, inner]) => [key, shown(inner)]),
  )
}

/**
 * A roster sheet as the migration compares it, with its ability words apart: they are what goes with BSData (a catalogue
 * pick prints BSData's, a VS pick VS Data's summaries), so, as the cut's measures do, the gate masks them and counts them.
 */
export function sheetOf(sheet: unknown) {
  const words: unknown[] = []
  const unworded: unknown = JSON.parse(JSON.stringify(sheet ?? null), (key, value: unknown) =>
    key === 'description' ? (words.push(value), undefined) : value,
  )
  return { sheet: shown(unworded), words: JSON.stringify(words) }
}

/**
 * The first field two reads differ in, as a path without list positions ('' for the whole value), with what it held
 * before and after (of a list that changed length, what only one of them holds), or null where they agree.
 */
export function firstDifference(a: unknown, b: unknown, at = ''): { path: string; before: unknown; after: unknown } | null {
  if (JSON.stringify(a) === JSON.stringify(b)) return null
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) {
    const held = (list: unknown[]) => new Set(list.map((item) => JSON.stringify(item)))
    const [left, right] = [held(a), held(b)]
    return { path: at, before: [...left].filter((item) => !right.has(item)), after: [...right].filter((item) => !left.has(item)) }
  }
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return { path: at, before: a, after: b }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
    const inner = firstDifference(left[key], right[key], Array.isArray(a) ? at : at ? `${at}.${key}` : key)
    if (inner) return inner
  }
  return { path: at, before: a, after: b }
}
