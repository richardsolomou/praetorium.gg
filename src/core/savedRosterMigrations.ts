import { z } from 'zod'
import { flooredPicks } from './printedDefaults'
import type { RosterPick } from './roster'

export function migrateStoredRoster<
  T extends {
    name: string
    catalogueId: string
    automaticName?: boolean | null
    locked?: boolean | null
    detachmentId?: string | null
    borrowedDetachmentId?: string | null
    picks: string
    prep?: string | null
    updatedAt?: bigint | number
    /** Saved by code that starts a choice on its printed default; a row without it gets `floor` on every unit, once. */
    printedDefaults?: boolean | null
  },
>(row: T) {
  if (row.picks.length > 1_000_000 || (row.prep?.length ?? 0) > 100_000 || (row.detachmentId?.length ?? 0) > 1_000)
    throw new Error('Saved roster exceeds migration limits')
  const savedPicks = z.array(z.record(z.string(), z.unknown())).parse(JSON.parse(row.picks)) as unknown as RosterPick[]
  if (row.prep) z.record(z.string(), z.unknown()).parse(JSON.parse(row.prep))
  const detachments = row.detachmentId
    ? row.detachmentId.startsWith('[')
      ? z.array(z.string()).parse(JSON.parse(row.detachmentId))
      : [row.detachmentId]
    : []
  const picks = row.printedDefaults ? savedPicks : flooredPicks(savedPicks)
  // Stored IDs are current (`scripts/rewriteRosterIds.ts`), so the book and picks stay as stored; a row saved before
  // printed defaults gets its units' cheapest choices, once.
  return {
    ...row,
    printedDefaults: true,
    automaticName: row.automaticName ?? !row.name,
    locked: row.locked ?? false,
    detachmentId: JSON.stringify(detachments),
    picks: JSON.stringify(picks) === JSON.stringify(savedPicks) ? row.picks : JSON.stringify(picks),
  }
}
