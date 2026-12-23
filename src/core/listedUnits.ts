import { listFamilyId } from './catalogueEdition'

/** For each other entry ID a book offers a unit under, the one its lists show the unit by, as `listedAsIn` decides and the faction index serves. */
export type ListedEntries = Readonly<Record<string, string>>

/** The entry ID lists show a unit by, from any of its own. */
export const listedEntryId = (entryId: string, listedAs: ListedEntries | undefined) =>
  listedAs && Object.hasOwn(listedAs, entryId) ? listedAs[entryId]! : entryId

/** Every entry ID of the unit one of them names, the listed one first. */
export function unitEntryIds(entryId: string, listedAs: ListedEntries | undefined) {
  const listed = listedEntryId(entryId, listedAs)
  return [listed, ...Object.keys(listedAs ?? {}).filter((other) => listedAs![other] === listed)]
}

/** The other entry IDs of a list's book, by the book it is on, else its family's where the index leaves that book out. */
export const listedEntriesOf = (
  factions: ReadonlyMap<string, { listedAs?: ListedEntries }>,
  list: { catalogueId: string; familyId?: string },
) => (factions.get(list.catalogueId) ?? factions.get(listFamilyId(list)))?.listedAs
