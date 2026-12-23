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
 * `held`, for a suite to skip on where it is false. CI syncs the pinned snapshot before every integration run, so there a
 * snapshot that is missing or can't be read fails the suite: skipped, it would drop its coverage and still pass.
 */
function heldOrFailingInCi(held: boolean, directory: string, wanted: string) {
  if (!held && process.env.CI) throw new Error(`${path.resolve(directory)} holds no catalogue snapshot with ${wanted}`)
  return held
}

/** Whether `directory` holds a snapshot with VS Data summaries, with or without the retired BSData tree. Throws in CI if not. */
export const holdsSummaries = (directory: string) =>
  heldOrFailingInCi(fs.existsSync(path.join(directory, 'summaries')), directory, 'VS Data summaries')

/**
 * Whether `directory` holds a snapshot the catalogue suites can read: its VS Data summaries, without the retired BSData
 * tree. A treed snapshot offers its units by their datasheets, so `unitNamed` would throw there instead of skipping.
 * Throws in CI if not.
 */
export const holdsVsData = (directory: string) =>
  holdsSummaries(directory) && heldOrFailingInCi(!holdsRetiredCatalogueTree(directory), directory, 'VS Data alone: it has the BSData tree')

/** The ID of the book a faction name gives, as `loaded.factions` names it. */
export function bookNamed(loaded: LoadedCatalogue, name: string) {
  const book = loaded.factions.find((faction) => faction.name === name)
  if (!book) throw new Error(`No book named ${name}`)
  return book.id
}

/** The entry ID a list of the book holds a unit by, found by the name a list shows it under. */
export function unitNamed(loaded: LoadedCatalogue, catalogueId: string, name: string) {
  const offered = vsOnlyUnitsIn(loaded, catalogueId).find(({ unit }) => vsUnitName(unit) === name)
  if (!offered) throw new Error(`${name} is not offered in ${catalogueId}`)
  return offered.entryId
}

/** A unit as the builder first adds it to the list, by its VS Data IDs, with `vs` changes on top. */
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

/** The datasheet a list's pick shows, as the builder's panel reads it. */
export function pickSheet(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  data: { catalogueId: string; detachmentIds: string[]; picks: RosterPick[]; pickIndex: number },
) {
  const read = { ...data, entryId: data.picks[data.pickIndex]!.entryId }
  return rosterDatasheet(loaded, read, false, rules)
}
