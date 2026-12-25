import { listFamilyId } from './catalogueEdition'

/** Maps every other entry ID a book offers a unit under to the one its lists show (`listedAsIn`). */
export type ListedEntries = Readonly<Record<string, string>>

export const listedEntryId = (entryId: string, listedAs: ListedEntries | undefined) =>
  listedAs && Object.hasOwn(listedAs, entryId) ? listedAs[entryId]! : entryId

/** The listed one first. */
export function unitEntryIds(entryId: string, listedAs: ListedEntries | undefined) {
  const listed = listedEntryId(entryId, listedAs)
  return [listed, ...Object.keys(listedAs ?? {}).filter((other) => listedAs![other] === listed)]
}

/** By the book the list is on, else its family's where the index leaves that book out. */
export const listedEntriesOf = (
  factions: ReadonlyMap<string, { listedAs?: ListedEntries }>,
  list: { catalogueId: string; familyId?: string },
) => (factions.get(list.catalogueId) ?? factions.get(listFamilyId(list)))?.listedAs
