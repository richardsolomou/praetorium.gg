/**
 * A datasheet a catalogue lists: its catalogue, entry, the VS Data unit it is in that book, whether that unit is the
 * book's own, and whether the entry is that unit's own datasheet (`direct`) rather than another book's the catalogue
 * takes in, as the Astra Militarum catalogue takes in the Imperial Agents Ministorum Priest.
 */
export type ListedDatasheet = { catalogueId: string; entryId: string; unitId: string; own: boolean; direct: boolean }

/**
 * The datasheets to compare, one per VS Data unit, in its own book's catalogue where one lists it, as an ally's
 * Detachments are not the roster's, and by its own entry over another book's datasheet taken in. Keyed by unit, so
 * datasheets of several books sharing one BSData entry (the Ministorum Priests) are each compared, each by its own entry.
 */
export function parityListing(listed: Iterable<ListedDatasheet>) {
  const listing = new Map<string, { catalogueId: string; entryId: string; rank: number }>()
  for (const { catalogueId, entryId, unitId, own, direct } of listed) {
    const rank = (own ? 2 : 0) + (direct ? 1 : 0)
    const held = listing.get(unitId)
    if (!held || rank > held.rank || (rank === held.rank && own)) listing.set(unitId, { catalogueId, entryId, rank })
  }
  return new Map([...listing].map(([unitId, { catalogueId, entryId }]) => [unitId, { catalogueId, entryId }]))
}

/**
 * Whether a VS build's sheet abilities agree with a catalogue option's: the same, apart from abilities the selected
 * wargear's own VS Data record brings (a Gun Drone's), which the catalogue's option prints as no ability of its own.
 */
export function abilitiesAgree(vs: readonly string[], catalogue: readonly string[], own: ReadonlySet<string>) {
  const kept = vs.filter((name) => !own.has(name) || catalogue.includes(name))
  return JSON.stringify(kept.toSorted()) === JSON.stringify(catalogue.toSorted())
}

/** A Unit line of a sheet: its name and characteristic values, its invulnerable save named InSv. */
export type UnitLine = { name: string; values: readonly { name: string; value: string }[] }

/**
 * The lines a VS build's sheet adds for a model bearing an invulnerable save its selected wargear brings (a storm
 * shield's), which the catalogue prints as no line of its own: named for one of the catalogue's lines and one of the
 * selected pieces ("Deathwatch Veteran (Storm Shield)"), and that line's values apart from the save.
 */
export function bearerSaveLines(vs: readonly UnitLine[], catalogue: readonly string[], pieces: readonly string[]) {
  const selected = new Set(pieces.map((piece) => piece.toLowerCase()))
  return new Set(
    vs.flatMap((line) => {
      const bearer = line.name.match(/^(.+) \((.+)\)$/)
      if (!bearer || !selected.has(bearer[2]!.toLowerCase()) || !line.values.some((value) => value.name === 'InSv')) return []
      const rest = `${bearer[1]}:${line.values.flatMap((value) => (value.name === 'InSv' ? [] : [value.value])).join('/')}`
      return catalogue.includes(rest) ? [`${line.name}:${line.values.map((value) => value.value).join('/')}`] : []
    }),
  )
}
