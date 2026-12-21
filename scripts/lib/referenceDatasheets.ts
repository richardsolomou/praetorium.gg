import { unitNameKey } from '../../src/core/name'
import { datasheetIn } from '../../src/shared/catalogue'
import { datasheetsOf, isReferenceDatasheet, type LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { unitsIn } from '../../src/shared/cataloguePicker'
import { describeDatasheetAbilities } from '../../src/shared/datasheetDescriptions'
import type { LoadedRules } from '../../src/shared/rules'
import { vsReferenceUnitsIn } from '../../src/shared/vsDataOffers'
import { vsReferenceUnitSheet } from '../../src/shared/vsOnlySheet'
import { withVsReferenceKeywords, withVsReferenceProfiles } from '../../src/shared/vsReferenceSheet'

/** A name to find a unit by, however VS Data spells it: its apostrophes, case and non-breaking hyphens. */
export const unitSearchKey = (name: string) => unitNameKey(name).replaceAll('\u2011', '-')

/** The entry ID of the reference datasheet a book prints under `name`, as its unit list names it. */
export function referenceEntryNamed(loaded: LoadedCatalogue, catalogueId: string, name: string): string | undefined {
  return unitsIn(loaded, catalogueId, '', { nonMatchedPlay: true }).find(
    (unit) => unitSearchKey(unit.name) === unitSearchKey(name) && isReferenceDatasheet(loaded, catalogueId, unit.id),
  )?.id
}

/** The entry IDs of the reference datasheets a book prints: its catalogue tree's, or with no tree, its VS Data units'. */
export function referenceEntriesIn(loaded: LoadedCatalogue, catalogueId: string): string[] {
  const tree = [...datasheetsOf(loaded.index, catalogueId)].filter((entryId) => isReferenceDatasheet(loaded, catalogueId, entryId))
  return tree.length ? tree : vsReferenceUnitsIn(loaded, catalogueId).map((offer) => offer.entryId)
}

/**
 * A book's reference datasheet before the page describes it: as its catalogue tree prints it, or, in a rules version with
 * no tree, as its VS Data unit alone prints it (`vsReferenceUnitSheet`), with VS Data's profiles, as the compiled
 * reference reads it then.
 */
export function referenceDatasheetIn(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const sheet = datasheetIn(loaded, catalogueId, entryId)
  if (sheet) return sheet
  const unit = vsReferenceUnitsIn(loaded, catalogueId).find((offer) => offer.entryId === entryId)?.unit
  const read = unit && vsReferenceUnitSheet(loaded, catalogueId, entryId, unit)
  return read ? withVsReferenceProfiles(loaded, catalogueId, entryId, read) : null
}

/**
 * A book's reference datasheet as its page shows it, as the compiled reference describes it: a catalogue tree's as a
 * reference page (`reference`), or one VS Data alone prints with VS Data's keywords.
 */
export function describedReferenceDatasheet(loaded: LoadedCatalogue, catalogueId: string, entryId: string, rules: LoadedRules | null) {
  const tree = datasheetIn(loaded, catalogueId, entryId)
  if (tree) return describeDatasheetAbilities(loaded, catalogueId, tree, rules, { reference: true })
  const described = describeDatasheetAbilities(loaded, catalogueId, referenceDatasheetIn(loaded, catalogueId, entryId), rules)
  return described && withVsReferenceKeywords(loaded, catalogueId, entryId, described)
}
