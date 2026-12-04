import { currentRosterIds, picksForRulesVersion } from '../../src/core/retiredCatalogueIds'
import type { RosterPick } from '../../src/core/roster'
import { detachmentIds, rosterFromRow } from '../../src/server/rosterPersistence'

/** The fields of a pick the ID maps move: its allied book, datasheet, choices, spreads and toggles. */
export const MAPPED = ['catalogueId', 'entryId', 'choices', 'spreads', 'toggles'] as const

/** A stored pick with its mapped fields taken from `read`; every other field, and the order they are stored in, stays. */
export function withMappedFields(stored: object, read: RosterPick): Record<string, unknown> {
  const next: Record<string, unknown> = { ...stored }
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

/** Reads a stored row as the server does; a test may read it otherwise, as P29's stored-ID read will. */
export type RosterReader = (row: Row) => RosterRead

/**
 * A stored row's read and the IDs the fold, retired-ID and roster-migration maps give it (`currentRosterIds`), whatever
 * the read path does with them; null for a row holding no ID they move. It prices nothing, so a run can skip a row before
 * pricing it.
 */
export function rosterIdCandidateOf(row: Row, read: RosterReader = rosterFromRow) {
  const before = read(row)
  const target = currentRosterIds(before)
  return moves(row, target) ? { before, target } : null
}

/**
 * A candidate row rewritten to its target IDs, with the fields that change and any way it fails the gate: it must read
 * and price (`priced`) as the row does today, and must not move again.
 */
export function rosterIdRewriteOf(
  row: Row,
  { before, target }: NonNullable<ReturnType<typeof rosterIdCandidateOf>>,
  priced: (list: RosterRead) => string,
  read: RosterReader = rosterFromRow,
) {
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
  const reread = read(rewritten)
  const failures = [
    ...(JSON.stringify(reread) !== JSON.stringify(before) ? ['READ DIFFERENCE: the rewritten row reads otherwise'] : []),
    ...(priced(reread) !== priced(before) ? ['PRICE DIFFERENCE: the rewritten row prices, checks or builds otherwise'] : []),
    // The rewritten row must hold the IDs the maps give: one they move again would need a second run.
    ...(moves(rewritten, currentRosterIds(reread)) ? ['CHAIN: a rewritten ID reads as another'] : []),
  ]
  return { rewritten, target, fields, failures }
}

/**
 * A pick a conversion cannot field, as stored on the list's new book `catalogueId`: its stored fields, served translation
 * and selections, with the IDs the maps move read there (`picksForRulesVersion`, as a copy moves a pick), not under the
 * retired rules version, where they stay as saved.
 */
export function unavailablePickOn(pick: RosterPick, catalogueId: string, from: string): RosterPick {
  const moved = picksForRulesVersion([pick], catalogueId, from)[0]!
  return withMappedFields(pick, moved) as unknown as RosterPick
}

/** Whether an unavailable pick goes out holding an ID the maps would still move on its book, or changes any other field. */
export function unavailablePickBreached(outgoing: RosterPick, stored: RosterPick, catalogueId: string) {
  const unmapped = (pick: RosterPick) =>
    JSON.stringify(Object.entries(pick).filter(([field]) => !(MAPPED as readonly string[]).includes(field)))
  const settled = picksForRulesVersion([outgoing], catalogueId, catalogueId)[0]!
  return mappedFields(settled) !== mappedFields(outgoing) || unmapped(outgoing) !== unmapped(stored)
}
