import { isReferenceDatasheet, type LoadedCatalogue } from './catalogueIndex'
import { unitsIn } from './cataloguePicker'
import { factionIndexFor } from './factionReferences'
import type { LoadedRules } from './rules'
import { vsDatasheetName } from './vsDataNames'
import { vsFirstPickOf } from './vsDataPicks'
import { holdsNoBsdataBooks, vsOnlyUnitOf } from './vsDataOffers'
import { isVsOnlyEntry, VS_ONLY_ENTRY } from './vsDataPoints'
import { vsUnitOf } from './vsDataProfiles'

/** Units available to each faction, so one simulator search can pick without first choosing a faction. */
export function combatUnitsFor(loaded: LoadedCatalogue, rules: LoadedRules | null, catalogueIds?: ReadonlySet<string>) {
  const { factions } = factionIndexFor(loaded, rules, catalogueIds)
  const shelves = factions.map((book) => ({
    book,
    units: unitsIn(loaded, book.id, '', { nonMatchedPlay: true }),
  }))
  return shelves.map(({ book, units }) => ({
    catalogueId: book.id,
    name: book.displayName,
    units: units.flatMap((unit) => {
      // A unit no catalogue tree defines, as one only VS Data defines or any of a rules version with no tree, is fielded
      // from its unit's VS Data lines (`vsOnlySheet`), by the pick a list first adds it as, which no tree can build in its
      // place. A book entry's lines are read by its unit, since VS Data joins the entry to it only through the tree; as with
      // a tree, only the book's own reference datasheets are offered, its allies left to the builder.
      const bookUnit =
        isVsOnlyEntry(unit.id) || loaded.index.definitions.has(unit.id) || !isReferenceDatasheet(loaded, book.id, unit.id)
          ? undefined
          : vsOnlyUnitOf(loaded, book.id, unit.id)
      const linesEntry = isVsOnlyEntry(unit.id) ? unit.id : bookUnit && `${VS_ONLY_ENTRY}${bookUnit.id}`
      const vs =
        linesEntry && vsUnitOf(loaded.vsProfiles, book.id, linesEntry)
          ? vsFirstPickOf(loaded, { catalogueId: book.id, detachmentIds: [] }, unit.id)
          : undefined
      // With no tree, a unit with no VS pick has nothing to build it, though its reference page lists it: a frozen datasheet
      // stays out of the simulator until a pick of it builds from VS Data alone.
      if (!vs && (holdsNoBsdataBooks(loaded) || !isReferenceDatasheet(loaded, book.id, unit.id))) return []
      const appName = vsDatasheetName(loaded, book.id, unit.id)
      // The official app's name, from VS Data, only where it differs, as the whole list goes to every device.
      return [
        {
          id: unit.id,
          slug: unit.slug,
          name: unit.name,
          ...(appName && appName !== unit.name ? { appName } : {}),
          ...(unit.nonMatchedPlay ? { nonMatchedPlay: unit.nonMatchedPlay } : {}),
          points: unit.points,
          ...(vs ? { vs } : {}),
        },
      ]
    }),
  }))
}
