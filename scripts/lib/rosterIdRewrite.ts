import { currentRosterIds } from '../../src/core/retiredCatalogueIds'
import type { RosterPick } from '../../src/core/roster'
import { detachmentIds, rosterFromRow } from '../../src/server/rosterPersistence'

/** The fields of a pick the ID maps move: its allied book, datasheet, choices, spreads and toggles. */
export const MAPPED = ['catalogueId', 'entryId', 'choices', 'spreads', 'toggles'] as const

/** A stored pick with its mapped fields taken from `read`; every other field, and the order they are stored in, stays. */
export function withMappedFields(stored: Record<string, unknown>, read: RosterPick) {
  const next = { ...stored }
  for (const field of MAPPED) {
    const value = read[field]
    if (value === undefined) delete next[field]
    else if (JSON.stringify(next[field]) !== JSON.stringify(value)) next[field] = value
  }
  return next
}

type Row = Parameters<typeof rosterFromRow>[0]
export type RosterRead = ReturnType<typeof rosterFromRow>

const mappedFields = (pick: RosterPick) => JSON.stringify(MAPPED.map((field) => pick[field] ?? null))

/** Whether a stored row holds an ID other than `target` gives it, comparing the mapped fields alone. */
function moves(row: Row, target: Pick<RosterRead, 'catalogueId' | 'detachmentIds' | 'borrowedDetachmentId' | 'picks'>) {
  const stored = JSON.parse(row.picks) as RosterPick[]
  return (
    target.catalogueId !== row.catalogueId ||
    JSON.stringify(target.detachmentIds) !== JSON.stringify(detachmentIds(row.detachmentId)) ||
    (target.borrowedDetachmentId ?? null) !== (row.borrowedDetachmentId ?? null) ||
    target.picks.length !== stored.length ||
    target.picks.some((pick, at) => mappedFields(pick) !== mappedFields(stored[at]!))
  )
}

/**
 * A stored row rewritten to the IDs the fold, retired-ID and roster-migration maps give it (`currentRosterIds`), whatever
 * the read path does with them, with the fields it changes and any way it fails the gate: it must read (`rosterFromRow`)
 * and price (`priced`) as the row does today, and must not move again. Null for a row holding no such ID.
 */
export function rosterIdRewriteOf(row: Row, priced: (list: RosterRead) => string) {
  const read = rosterFromRow(row)
  const target = currentRosterIds(read)
  if (!moves(row, target)) return null
  const stored = JSON.parse(row.picks) as Record<string, unknown>[]
  const fields = [
    ...(target.catalogueId !== row.catalogueId ? ['book'] : []),
    ...(JSON.stringify(target.detachmentIds) !== JSON.stringify(detachmentIds(row.detachmentId)) ? ['Detachments'] : []),
    ...((target.borrowedDetachmentId ?? null) !== (row.borrowedDetachmentId ?? null) ? ['borrowed Detachment'] : []),
    ...(target.picks.some((pick, at) => mappedFields(pick) !== mappedFields(stored[at] as RosterPick)) ? ['picks'] : []),
  ]
  const rewritten: Row = {
    ...row,
    catalogueId: target.catalogueId,
    detachmentId: JSON.stringify(target.detachmentIds),
    borrowedDetachmentId: target.borrowedDetachmentId ?? null,
    picks: JSON.stringify(stored.map((pick, at) => withMappedFields(pick, target.picks[at]!))),
  }
  const reread = rosterFromRow(rewritten)
  const failures = [
    ...(JSON.stringify(reread) !== JSON.stringify(read) ? ['READ DIFFERENCE: the rewritten row reads otherwise'] : []),
    ...(priced(reread) !== priced(read) ? ['PRICE DIFFERENCE: the rewritten row prices, checks or builds otherwise'] : []),
    // The rewritten row must hold the IDs the maps give: one they move again would need a second run.
    ...(moves(rewritten, currentRosterIds(reread)) ? ['CHAIN: a rewritten ID reads as another'] : []),
  ]
  return { rewritten, target, fields, failures }
}
