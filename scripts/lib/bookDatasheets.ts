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

/** VS Data's spellings differ in apostrophes, case and non-breaking hyphens. */
export const unitSearchKey = (name: string) => unitNameKey(name).replaceAll('\u2011', '-')

/** Legends and Crucible included, as a player finds it. */
export function bookUnitNamed(loaded: LoadedCatalogue, catalogueId: string, name: string) {
  const unit = unitsIn(loaded, catalogueId, '', { nonMatchedPlay: true }).find((candidate) => candidate.name === name)
  if (!unit) throw new Error(`${catalogueId} lists no unit named ${name}`)
  return unit
}

export function addedPick(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  name: string,
): RosterPick {
  const entryId = bookUnitNamed(loaded, list.catalogueId, name).id
  const vs = vsFirstPickOf(loaded, list, entryId)
  return { catalogueId: list.catalogueId, entryId, ...(vs ? { vs } : {}) }
}

export function referenceEntryNamed(loaded: LoadedCatalogue, catalogueId: string, name: string): string | undefined {
  return unitsIn(loaded, catalogueId, '', { nonMatchedPlay: true }).find(
    (unit) => unitSearchKey(unit.name) === unitSearchKey(name) && isReferenceDatasheet(loaded, catalogueId, unit.id),
  )?.id
}

export function referenceEntriesIn(loaded: LoadedCatalogue, catalogueId: string): string[] {
  return vsReferenceUnitsIn(loaded, catalogueId).map((offer) => offer.entryId)
}

/** Before the page describes it, as the compiled reference reads it. */
export function referenceDatasheetIn(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const unit = vsReferenceUnitsIn(loaded, catalogueId).find((offer) => offer.entryId === entryId)?.unit
  const read = unit && vsReferenceUnitSheet(loaded, catalogueId, entryId, unit)
  return read ? withVsReferenceProfiles(loaded, catalogueId, entryId, read) : null
}

export function describedReferenceDatasheet(loaded: LoadedCatalogue, catalogueId: string, entryId: string, rules: LoadedRules | null) {
  const described = describeDatasheetAbilities(loaded, catalogueId, referenceDatasheetIn(loaded, catalogueId, entryId), rules)
  return described && withVsReferenceKeywords(loaded, catalogueId, entryId, described)
}
