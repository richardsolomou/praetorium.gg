import { z } from 'zod'
import { fromBase64Url, toBase64Url } from './base64'
import {
  type CatalogueChange,
  type CatalogueChangeSet,
  catalogueChangeSetSchema,
  isEmptyChangeSet,
  type RecordedChangeSet,
} from './catalogueChanges'
import { compareText } from './text'

/**
 * A snapshot's id hashes what it packs, so an entry can only name the snapshot its change started from (or a reconstructed
 * `upstream:` id), which with the source revisions identifies it.
 */
export type CatalogueHistoryEntry = {
  from: string
  revisions: Record<string, string>
  recordedAt: number
  changes: CatalogueChangeSet
}

type CatalogueHistory = { format: typeof CATALOGUE_HISTORY_FORMAT; entries: CatalogueHistoryEntry[] }

export const CATALOGUE_HISTORY_FORMAT = 'praetorium.catalogue-history.v1' as const

/** Years of hourly publishing, each entry bounded by the change set's own limit. */
export const CATALOGUE_HISTORY_LIMIT = 5000

export const catalogueHistorySchema: z.ZodType<CatalogueHistory> = z.object({
  format: z.literal(CATALOGUE_HISTORY_FORMAT),
  entries: z
    .array(
      z.object({
        from: z.string().min(1),
        revisions: z.record(z.string(), z.string()),
        recordedAt: z.number().int().nonnegative(),
        changes: catalogueChangeSetSchema,
      }),
    )
    .max(CATALOGUE_HISTORY_LIMIT),
})

export const historyKey = (entry: Pick<CatalogueHistoryEntry, 'from' | 'revisions'>) =>
  JSON.stringify([entry.from, Object.entries(entry.revisions).toSorted(([left], [right]) => compareText(left, right))])

/** A repeated or empty entry changes nothing, so running a publish twice writes the same file. */
export function appendHistory(history: readonly CatalogueHistoryEntry[], entry: CatalogueHistoryEntry): CatalogueHistoryEntry[] {
  if (isEmptyChangeSet(entry.changes)) return [...history]
  const key = historyKey(entry)
  if (history.some((known) => historyKey(known) === key)) return [...history]
  return [...history, entry].toSorted(
    (left, right) => left.recordedAt - right.recordedAt || compareText(historyKey(left), historyKey(right)),
  )
}

type HistoryCursor = { recordedAt: number; key: string }

/** Newest first, ordered by time then key so entries sharing a time each land on exactly one page. */
export function historyPage(history: readonly CatalogueHistoryEntry[], limit: number, before?: HistoryCursor) {
  const newestFirst = history
    .map((entry) => ({ entry, key: historyKey(entry) }))
    .toSorted((left, right) => right.entry.recordedAt - left.entry.recordedAt || compareText(right.key, left.key))
  const remaining = before
    ? newestFirst.filter(
        ({ entry, key }) =>
          entry.recordedAt < before.recordedAt || (entry.recordedAt === before.recordedAt && compareText(key, before.key) < 0),
      )
    : newestFirst
  const page = remaining.slice(0, limit)
  const last = page.at(-1)
  return {
    entries: page.map(({ entry }) => entry),
    next: last && remaining.length > limit ? { recordedAt: last.entry.recordedAt, key: last.key } : null,
  }
}

export function encodeHistoryCursor(cursor: HistoryCursor) {
  return toBase64Url(new TextEncoder().encode(JSON.stringify([cursor.recordedAt, cursor.key])))
}

/** Null for anything that is not a cursor. */
export function decodeHistoryCursor(text: string): HistoryCursor | null {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(fromBase64Url(text)))
    const cursor = z.tuple([z.number().int().nonnegative(), z.string().min(1)]).safeParse(parsed)
    return cursor.success ? { recordedAt: cursor.data[0], key: cursor.data[1] } : null
  } catch {
    return null
  }
}

export function historySince(history: readonly CatalogueHistoryEntry[], after: number, limit: number): RecordedChangeSet[] {
  return history
    .filter((entry) => entry.recordedAt > after)
    .slice(-limit)
    .map(({ recordedAt, changes }) => ({ recordedAt, changes }))
}

/** A larger update starts closed on the index. */
const INLINE_UPDATE_CHANGES = 5

type SharedChanges = { factions: { catalogueId: string; faction: string }[]; changes: CatalogueChange[] }

/** Armies built on one book, as the Space Marine chapters, record the same changes, so each is said once under all of them. */
function sharedChanges(changes: CatalogueChangeSet): SharedChanges[] {
  const armies = new Map<string, { change: CatalogueChange; factions: SharedChanges['factions'] }>()
  for (const { catalogueId, faction, changes: recorded } of changes.factions)
    for (const change of recorded) {
      const shared = armies.get(JSON.stringify(change)) ?? { change, factions: [] }
      shared.factions.push({ catalogueId, faction })
      armies.set(JSON.stringify(change), shared)
    }
  const groups = new Map<string, SharedChanges>()
  for (const { change, factions } of armies.values()) {
    const key = JSON.stringify(factions.map((faction) => faction.catalogueId))
    const group = groups.get(key) ?? { factions, changes: [] }
    group.changes.push(change)
    groups.set(key, group)
  }
  return [...groups.values()]
}

/** `total` includes the changes past the set's bound. */
export function updateSummary(changes: CatalogueChangeSet) {
  const groups = sharedChanges(changes)
  const total = groups.reduce((sum, group) => sum + group.changes.length, 0) + changes.omitted
  return { groups, total, open: total <= INLINE_UPDATE_CHANGES }
}

/**
 * Derived from the history alone, so it is the same on every instance and page; the digest tells two updates of one day
 * apart.
 */
export const updateAnchor = (recordedAt: number, digest: string) =>
  `update-${new Date(recordedAt).toISOString().slice(0, 10)}-${digest.slice(0, 8)}`
