import rawBookNames from '../../catalogue/legacy-ids/book-names.json' with { type: 'json' }
import { catalogueEditionId, editionFamilyId } from './catalogueEdition'
import { onFoldedEdition } from './editionMigrations'
import { currentCatalogueId, currentRosterIds, retiredPick, withCurrentFamily } from './retiredCatalogueIds'

/**
 * The one reader of history: battle logs and digests, sealed snapshots, hidden-list games, and winning-list verdicts an
 * earlier catalogue revision imported. Each keeps the IDs it was saved with, so it reads through the edition folds, the
 * retired-ID map and the roster migrations, in that order, where a read of current data takes the IDs it stores.
 */

type RosterIds = Parameters<typeof currentRosterIds>[0]

const namedBooks = new Set(Object.keys(rawBookNames.names))

/**
 * A frozen book: a book of a retired rules version no fold covers, whose qualified ID `catalogue/legacy-ids/book-names.json`
 * names. That file also names plain book IDs, which are no rules version's own.
 */
export const frozenBook = (catalogueId: string) =>
  catalogueEditionId(catalogueId) !== null && namedBooks.has(catalogueId) && !onFoldedEdition(catalogueId)

/** A history list's book, Detachments, borrowed Detachment and picks' mapped fields, as the maps read them today. */
export function historyList<T extends RosterIds>(list: T): T {
  const read = currentRosterIds(list)
  if (!frozenBook(read.catalogueId)) return read
  // `currentPick` reads an ID qualified by its rules version as that version's own. A frozen version has no served
  // catalogue of its own, so its own datasheet IDs can be read nowhere, and the retired-ID map's keys are dead IDs no
  // served version uses: reading a frozen list's picks through that map is the one read that names them, and it cannot
  // move a served version's own ID. The roster migrations, whose keys are live, stay out.
  return {
    ...read,
    ...(read.picks ? { picks: read.picks.map(retiredPick) } : {}),
    ...(read.units ? { units: read.units.map(retiredPick) } : {}),
  }
}

/**
 * A battle seat's copy (`copiedArmy`'s book and Detachments) as the history reader reads it today. A digest stored before
 * a fold or a retired-ID map holds the IDs its fold gave then, so every reader of a stored digest's copy reads it here. A
 * frozen book keeps its book as stored, which only that rules version knows; its `familyId` is read through the
 * retired-book map (`withCurrentFamily`), and the faction readers group by it.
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

/** The faction family of a book a battle fielded, as the history reader reads it today. */
export const historyFamilyId = (catalogueId: string) => historyCopy({ catalogueId, detachmentIds: [] }).familyId

/** The datasheets a battle seat fielded (its digest's `fielded`), as the history reader reads them under its book. */
export const historyDatasheets = (catalogueId: string, fielded: readonly string[]) =>
  historyList({ catalogueId, detachmentIds: [], picks: fielded.map((entryId) => ({ entryId })) }).picks.map(({ entryId }) => entryId)

/** The faction an ID names in `factionsById`, or the one it names through the retired-book map. */
export const historyFactionOf = <T>(catalogueId: string, factionsById: ReadonlyMap<string, T>) =>
  factionsById.get(catalogueId) ?? factionsById.get(currentCatalogueId(catalogueId))

/**
 * The battle faction, with its Detachments, a history seat fielded: by its book, else by its copy, which reads a book on
 * a rules version folded since as the current one, else, for a frozen book alone, by its family. A folded book with no
 * copy (a sealed entry) names none, as before this reader.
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
 * A stored player preference (a favourite faction or Detachment, a remembered simulator side) on the faction it names
 * today: read by the history reader, then on its family, books of its picks included. These name a faction rather than a
 * rules version, and every surface that matches them serves the default rules alone (reference pages, the simulator's
 * units), so one saved under any other version's ID, retired or folded, reads as the faction the app serves now.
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
