/**
 * A datasheet a catalogue lists: its catalogue, entry, the VS Data unit it is in that book, whether that unit is the
 * book's own, and whether the entry is that unit's own datasheet (`direct`) rather than another book's the catalogue
 * takes in, as the Astra Militarum catalogue takes in the Imperial Agents Ministorum Priest.
 */
export type ListedDatasheet = { catalogueId: string; entryId: string; unitId: string; own: boolean; direct: boolean }

/** The datasheets to compare, by catalogue entry, in its own book's catalogue where one lists it, as an ally's Detachments are not the roster's. */
export function parityListing(listed: Iterable<ListedDatasheet>) {
  const listing = new Map<string, { catalogueId: string; entryId: string }>()
  for (const { catalogueId, entryId, own } of listed) if (!listing.has(entryId) || own) listing.set(entryId, { catalogueId, entryId })
  return listing
}

/** Whether a VS build's sheet abilities agree with a catalogue option's. */
export function abilitiesAgree(vs: readonly string[], catalogue: readonly string[], _own: ReadonlySet<string>) {
  return JSON.stringify(vs.toSorted()) === JSON.stringify(catalogue.toSorted())
}

/** A Unit line of a sheet: its name and characteristic values, its invulnerable save named InSv. */
export type UnitLine = { name: string; values: readonly { name: string; value: string }[] }

/** The lines a VS build's sheet adds for a model bearing a save its selected wargear brings: none are read yet. */
export function bearerSaveLines(_vs: readonly UnitLine[], _catalogue: readonly string[], _pieces: readonly string[]) {
  return new Set<string>()
}
