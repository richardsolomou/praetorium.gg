import rawBookNames from '../../catalogue/legacy-ids/book-names.json' with { type: 'json' }
import { catalogueEditionId, editionFamilyId } from './catalogueEdition'
import { onFoldedEdition } from './editionMigrations'
import { currentCatalogueId, currentRosterIds, retiredPick, withCurrentFamily } from './retiredCatalogueIds'

/**
 * History keeps the IDs it was saved with, so it reads through the edition folds, the retired-ID map and the roster
 * migrations, in that order, where current data takes the IDs it stores.
 */

type RosterIds = Parameters<typeof currentRosterIds>[0]

const namedBooks = new Set(Object.keys(rawBookNames.names))

/**
 * A book of a retired rules version no fold covers; `book-names.json` also names plain book IDs, which are no rules
 * version's own.
 */
export const frozenBook = (catalogueId: string) =>
  catalogueEditionId(catalogueId) !== null && namedBooks.has(catalogueId) && !onFoldedEdition(catalogueId)

export function historyList<T extends RosterIds>(list: T): T {
  const read = currentRosterIds(list)
  if (!frozenBook(read.catalogueId)) return read
  // A frozen version has no served catalogue, so only the retired-ID map, whose keys are dead IDs, can name its picks; the
  // roster migrations, whose keys are live, stay out.
  return {
    ...read,
    ...(read.picks ? { picks: read.picks.map(retiredPick) } : {}),
    ...(read.units ? { units: read.units.map(retiredPick) } : {}),
  }
}

/**
 * A stored digest holds the IDs its folds gave then, so every reader of its copy reads it here; a frozen book keeps its
 * book, and readers group it by `familyId`.
 */
export function historyCopy<T extends { catalogueId: string; detachmentIds: readonly string[] }>(copied: T): T & { familyId: string } {
  const read = historyList({ catalogueId: copied.catalogueId, detachmentIds: copied.detachmentIds })
  return {
    ...copied,
    catalogueId: read.catalogueId,
    detachmentIds: [...read.detachmentIds],
    familyId: editionFamilyId(withCurrentFamily(read.catalogueId)),
  }
}

export const historyFamilyId = (catalogueId: string) => historyCopy({ catalogueId, detachmentIds: [] }).familyId

export const historyDatasheets = (catalogueId: string, fielded: readonly string[]) =>
  historyList({ catalogueId, detachmentIds: [], picks: fielded.map((entryId) => ({ entryId })) }).picks.map(({ entryId }) => entryId)

export const historyFactionOf = <T>(catalogueId: string, factionsById: ReadonlyMap<string, T>) =>
  factionsById.get(catalogueId) ?? factionsById.get(currentCatalogueId(catalogueId))

/**
 * By its book, else its copy, else for a frozen book alone its family; a folded book with no copy (a sealed entry) names
 * none.
 */
export function historyFaction<T>(
  seat: { built: { catalogueId: string } | null; copied: { catalogueId: string; detachmentIds: readonly string[] } | null },
  factionsById: ReadonlyMap<string, T>,
): T | undefined {
  const book = seat.built?.catalogueId
  if (!book) return undefined
  return (
    historyFactionOf(book, factionsById) ??
    (seat.copied ? historyFactionOf(historyCopy(seat.copied).catalogueId, factionsById) : undefined) ??
    (frozenBook(book) ? factionsById.get(historyFamilyId(book)) : undefined)
  )
}

/**
 * A preference names a faction, not a rules version, so one saved under a retired, folded or earlier default version reads
 * as the faction served now; the server keeps those on a version it still serves (`preferenceIds`).
 */
export function currentFactionIds<T extends RosterIds>(stored: T): T {
  const read = historyList(stored)
  const family = (catalogueId: string) => editionFamilyId(withCurrentFamily(catalogueId))
  const onFamily = <P extends { catalogueId?: string }>(pick: P): P =>
    pick.catalogueId ? { ...pick, catalogueId: family(pick.catalogueId) } : pick
  return {
    ...read,
    catalogueId: family(read.catalogueId),
    ...(read.picks ? { picks: read.picks.map(onFamily) } : {}),
    ...(read.units ? { units: read.units.map(onFamily) } : {}),
  }
}
