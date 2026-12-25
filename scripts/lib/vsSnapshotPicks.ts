import fs from 'node:fs'
import path from 'node:path'
import type { RosterPick, VsPick } from '../../src/core/roster'
import { vsReferenceDatasheet } from '../../src/server/canonicalCatalogue'
import { holdsRetiredCatalogueTree } from '../../src/server/catalogueSnapshot'
import { datasheetSlug, type LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { rosterDatasheet } from '../../src/shared/rosterReads'
import type { LoadedRules } from '../../src/shared/rules'
import { vsOnlyUnitsIn, vsUnitName } from '../../src/shared/vsDataOffers'
import { vsFirstPickOf } from '../../src/shared/vsDataPicks'

/**
 * CI syncs the pinned snapshot before every run, so there a missing one throws: a skipped suite would drop its coverage and
 * still pass.
 */
function heldOrFailingInCi(held: boolean, directory: string, wanted: string) {
  if (!held && process.env.CI) throw new Error(`${path.resolve(directory)} holds no catalogue snapshot with ${wanted}`)
  return held
}

export const holdsSummaries = (directory: string) =>
  heldOrFailingInCi(fs.existsSync(path.join(directory, 'summaries')), directory, 'VS Data summaries')

/**
 * A snapshot with the retired BSData tree offers units by their datasheets, so `unitNamed` would throw there instead of
 * skipping.
 */
export const holdsVsData = (directory: string) =>
  holdsSummaries(directory) && heldOrFailingInCi(!holdsRetiredCatalogueTree(directory), directory, 'VS Data alone: it has the BSData tree')

export function bookNamed(loaded: LoadedCatalogue, name: string) {
  const book = loaded.factions.find((faction) => faction.name === name)
  if (!book) throw new Error(`No book named ${name}`)
  return book.id
}

export function unitNamed(loaded: LoadedCatalogue, catalogueId: string, name: string) {
  const offered = vsOnlyUnitsIn(loaded, catalogueId).find(({ unit }) => vsUnitName(unit) === name)
  if (!offered) throw new Error(`${name} is not offered in ${catalogueId}`)
  return offered.entryId
}

export function firstPick(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  entryId: string,
  vs: Partial<VsPick> = {},
): RosterPick {
  const first = vsFirstPickOf(loaded, list, entryId)
  if (!first) throw new Error(`${entryId} has no VS pick in ${list.catalogueId}`)
  return { entryId, vs: { ...first, ...vs } }
}

/** The reference page a book prints for a unit, as a player opens it: on a VS-only snapshot, VS Data's sheet of the unit. */
export const referencePage = (loaded: LoadedCatalogue, rules: LoadedRules | null, catalogueId: string, entryId: string) =>
  vsReferenceDatasheet(loaded, catalogueId, datasheetSlug(loaded, catalogueId, entryId), rules)

export function pickSheet(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  data: { catalogueId: string; detachmentIds: string[]; picks: RosterPick[]; pickIndex: number },
) {
  const read = { ...data, entryId: data.picks[data.pickIndex]!.entryId }
  return rosterDatasheet(loaded, read, false, rules)
}
