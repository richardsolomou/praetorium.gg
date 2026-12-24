import { unitNameKey } from '../../src/core/name'
import type { RosterPick } from '../../src/core/roster'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { isReferenceDatasheet } from '../../src/shared/catalogueIndex'
import { unitsIn } from '../../src/shared/cataloguePicker'
import { describeDatasheetAbilities } from '../../src/shared/datasheetDescriptions'
import type { LoadedRules } from '../../src/shared/rules'
import { vsReferenceUnitsIn } from '../../src/shared/vsDataOffers'
import { vsFirstPickOf } from '../../src/shared/vsDataPicks'
import { vsReferenceUnitSheet } from '../../src/shared/vsOnlySheet'
import { withVsReferenceKeywords, withVsReferenceProfiles } from '../../src/shared/vsReferenceSheet'

/** A name to find a unit by, however VS Data spells it: its apostrophes, case and non-breaking hyphens. */
export const unitSearchKey = (name: string) => unitNameKey(name).replaceAll('\u2011', '-')

/** A book's unit by the name its roster picker lists it under, Legends and Crucible included, as a player finds it. */
export function bookUnitNamed(loaded: LoadedCatalogue, catalogueId: string, name: string) {
  const unit = unitsIn(loaded, catalogueId, '', { nonMatchedPlay: true }).find((candidate) => candidate.name === name)
  if (!unit) throw new Error(`${catalogueId} lists no unit named ${name}`)
  return unit
}

/** A book's unit as the builder adds it to a list: by its entry ID, with the VS pick it starts as (`vsFirstPickOf`). */
export function addedPick(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  name: string,
): RosterPick {
  const entryId = bookUnitNamed(loaded, list.catalogueId, name).id
  const vs = vsFirstPickOf(loaded, list, entryId)
  return { catalogueId: list.catalogueId, entryId, ...(vs ? { vs } : {}) }
}

/** The entry ID of the reference datasheet a book prints under `name`, as its unit list names it. */
export function referenceEntryNamed(loaded: LoadedCatalogue, catalogueId: string, name: string): string | undefined {
  return unitsIn(loaded, catalogueId, '', { nonMatchedPlay: true }).find(
    (unit) => unitSearchKey(unit.name) === unitSearchKey(name) && isReferenceDatasheet(loaded, catalogueId, unit.id),
  )?.id
}

/** The entry IDs of the reference datasheets a book prints: its VS Data units'. */
export function referenceEntriesIn(loaded: LoadedCatalogue, catalogueId: string): string[] {
  return vsReferenceUnitsIn(loaded, catalogueId).map((offer) => offer.entryId)
}

/**
 * A book's reference datasheet before the page describes it: as its VS Data unit prints it (`vsReferenceUnitSheet`),
 * with VS Data's profiles, as the compiled reference reads it.
 */
export function referenceDatasheetIn(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const unit = vsReferenceUnitsIn(loaded, catalogueId).find((offer) => offer.entryId === entryId)?.unit
  const read = unit && vsReferenceUnitSheet(loaded, catalogueId, entryId, unit)
  return read ? withVsReferenceProfiles(loaded, catalogueId, entryId, read) : null
}

/** A book's reference datasheet as its page shows it, as the compiled reference describes it, with VS Data's keywords. */
export function describedReferenceDatasheet(loaded: LoadedCatalogue, catalogueId: string, entryId: string, rules: LoadedRules | null) {
  const described = describeDatasheetAbilities(loaded, catalogueId, referenceDatasheetIn(loaded, catalogueId, entryId), rules)
  return described && withVsReferenceKeywords(loaded, catalogueId, entryId, described)
}
