import rawBookNames from '../../catalogue/legacy-ids/book-names.json' with { type: 'json' }
import rawBooks from '../../catalogue/legacy-ids/books.json' with { type: 'json' }
import { nameOf } from '../core/catalogue'
import { remember } from '../core/collections'
import { legacyIdsSchema } from '../core/legacyIds'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsFactionOf } from './factionNames'
import { wargearKey } from '../core/wargearNames'
import { normalized } from './importMismatch'
import { storedNames } from './importNames'
import { vsDefinitionsOf } from './vsDataBuild'
import { datasheetOf, idsIn, inBook } from './vsDataPoints'
import { vsSpelling } from './wargearSpellings'

// The English names VS Data gives what a list stores, the official app's, by the IDs the list holds read through the
// rules version's frozen maps; each is undefined where VS Data has no record for the ID.

const books = legacyIdsSchema.parse(rawBooks).ids
/** The books BSData named; a retired book's ID the frozen map still files under a VS Data faction has no name there. */
const namedBooks = new Set(Object.keys(rawBookNames.names))

/** The names BSData gave each datasheet, by stored entry ID, frozen (`ImportNames.datasheetNames`). */
export type FrozenDatasheetNames = ReadonlyMap<string, readonly string[]>

const editionOf = (catalogueId: string) => (catalogueId.includes('~') ? catalogueId.slice(0, catalogueId.indexOf('~')) : null)
const bookOf = (catalogueId: string) => catalogueId.slice(catalogueId.indexOf('~') + 1)
/** An earlier rules version names its books and datasheets as its own catalogue did, not as BSData last named them. */
const isEarlier = (loaded: LoadedCatalogue) => Boolean(loaded.edition && !loaded.edition.default)

/**
 * The VS Data faction a book is, where no other book of its rules version is that faction too: an earlier rules version
 * files every Space Marine chapter under one, which would name a chapter's list by the whole army.
 */
function soleVsFaction(loaded: LoadedCatalogue, catalogueId: string) {
  const filed = loaded.vsRoster?.books
  const id = filed?.[bookOf(catalogueId)]
  if (!id) return undefined
  const counted = isEarlier(loaded)
    ? loaded.factions.map((faction) => bookOf(faction.id))
    : Object.keys(filed).filter((book) => namedBooks.has(book))
  return counted.filter((book) => filed[book] === id).length <= 1 ? id : undefined
}

export const vsFactionName = (loaded: LoadedCatalogue, catalogueId: string) =>
  soleVsFaction(loaded, catalogueId) ? vsFactionOf(loaded, catalogueId)?.name : undefined

const sharedNamesOf = new WeakMap<LoadedCatalogue, ReadonlySet<string>>()
const frozenSharedNamesOf = new WeakMap<FrozenDatasheetNames, WeakMap<LoadedCatalogue, ReadonlySet<string>>>()
const frozenOnlySharedNamesOf = new WeakMap<FrozenDatasheetNames, WeakMap<LoadedCatalogue, ReadonlySet<string>>>()

/** The VS Data unit names that datasheets named apart by `nameOfDatasheet` read as alike, by name normalized. */
function namesSharedBy(loaded: LoadedCatalogue, nameOfDatasheet: (entryId: string) => string | undefined) {
  const definitions = vsDefinitionsOf(loaded)
  const datasheets = new Map<string, Set<string>>()
  for (const [key, unit] of Object.entries(loaded.vsRoster?.units ?? {})) {
    const datasheet = nameOfDatasheet(datasheetOf(key))
    const name = unit ? definitions?.get('unit', unit)?.name : undefined
    if (name && datasheet) datasheets.set(normalized(name), (datasheets.get(normalized(name)) ?? new Set()).add(datasheet))
  }
  return new Set([...datasheets].flatMap(([name, named]) => (named.size > 1 ? [name] : [])))
}

/**
 * The VS Data unit names that differently named datasheets read as: one Soul Grinder for BSData's four god-named ones, or
 * a Legends datasheet VS Data names as the current one. Each datasheet is named as BSData last named it, from the frozen
 * names where they are given for the current rules version and hold it, else from the catalogue.
 */
function sharedNames(loaded: LoadedCatalogue, given?: FrozenDatasheetNames) {
  const frozen = isEarlier(loaded) ? undefined : given
  const nameOfDatasheet = (entryId: string) => {
    const named = frozen?.get(entryId)?.at(-1)
    if (named) return named
    const definition = loaded.index.definitions.get(entryId)
    return definition && nameOf(definition, loaded.index.definitions)
  }
  const cache = frozen?.size ? remember(frozenSharedNamesOf, frozen, () => new WeakMap()) : sharedNamesOf
  return remember(cache, loaded, () => namesSharedBy(loaded, nameOfDatasheet))
}

/** A datasheet's VS Data unit name, where VS Data defines one. */
function vsUnitName(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const id = inBook(loaded.vsRoster?.units, catalogueId, entryId)
  return id ? vsDefinitionsOf(loaded)?.get('unit', id)?.name : undefined
}

/** A datasheet's name from VS Data, where it names that datasheet alone; one it shares would read back as another. */
export function vsDatasheetName(loaded: LoadedCatalogue, catalogueId: string, entryId: string, frozen?: FrozenDatasheetNames) {
  const name = vsUnitName(loaded, catalogueId, entryId)
  return name && !sharedNames(loaded, frozen).has(normalized(name)) ? name : undefined
}

/**
 * `vsDatasheetName` read from VS Data and the frozen names alone, never the catalogue's BSData tree, which a catalogue
 * read from VS Data alone does not hold: a datasheet with no frozen name in the loaded rules version, as a unit held
 * under its own VS Data ID, is left out of telling which names are shared.
 */
export function vsFrozenDatasheetName(loaded: LoadedCatalogue, catalogueId: string, entryId: string, frozen: FrozenDatasheetNames) {
  const name = vsUnitName(loaded, catalogueId, entryId)
  if (!name) return undefined
  const shared = remember(
    remember(frozenOnlySharedNamesOf, frozen, () => new WeakMap()),
    loaded,
    () => namesSharedBy(loaded, (id) => storedNames(frozen, loaded, id)?.at(-1)),
  )
  return shared.has(normalized(name)) ? undefined : name
}

/** A datasheet's English name: VS Data's, else the catalogue's. */
export function datasheetName(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const definition = loaded.index.definitions.get(entryId)
  return vsDatasheetName(loaded, catalogueId, entryId) ?? (definition ? nameOf(definition, loaded.index.definitions) : undefined)
}

export function vsDetachmentName(loaded: LoadedCatalogue, detachmentId: string) {
  const id = loaded.vsRoster?.detachments[detachmentId]
  return id ? vsDefinitionsOf(loaded)?.get('detachment', id)?.name : undefined
}

export const vsEnhancementName = (loaded: LoadedCatalogue, enhancementId: string) =>
  vsDefinitionsOf(loaded)?.get('enhancement', enhancementId)?.name

/**
 * Names a datasheet's wargear as VS Data names it on the datasheet's unit, matched through the reviewed spellings; a
 * piece the unit's VS Data wargear does not hold keeps the name it was given. Imports read it back (`appSpellingsOf`).
 */
export function vsWargearNames(loaded: LoadedCatalogue, catalogueId: string, entryId: string): (name: string) => string {
  const definitions = vsDefinitionsOf(loaded)
  const unit = inBook(loaded.vsRoster?.units, catalogueId, entryId)
  if (!definitions || !unit) return (name) => name
  const ids = new Set([
    ...definitions.modelsOf(unit).flatMap((model) => Object.keys(model.data.wargear)),
    ...definitions.optionsOf(unit).flatMap((option) => [...option.data.choices, ...Object.keys(option.data.replaces ?? {})]),
  ])
  for (const id of ids) for (const held of Object.keys(definitions.get('wargear', id)?.data.includes ?? {})) ids.add(held)
  const byKey = new Map<string, string>()
  for (const id of ids) {
    const name = definitions.get('wargear', id)?.name
    if (name && !byKey.has(wargearKey(name))) byKey.set(wargearKey(name), name)
  }
  const keys = new Set(byKey.keys())
  return (name) => byKey.get(vsSpelling(name, keys, unit)) ?? name
}

/**
 * The catalogue name each of `names`, a datasheet's wargear, reads as from the name `vsWargearNames` gives it, by that
 * name normalized; a name two of them would be given reads as neither, and one of them already has reads as that one.
 */
export function appSpellingsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string, names: Iterable<string>) {
  const named = vsWargearNames(loaded, catalogueId, entryId)
  const own = new Set([...names].map(normalized))
  const found = new Map<string, string | null>()
  for (const name of own) {
    const key = normalized(named(name))
    if (own.has(key)) continue
    found.set(key, found.has(key) && found.get(key) !== name ? null : name)
  }
  return found
}

/** The ruleset an export names: the list's VS Data faction where it is that book alone, under its rules version where that is not the base one; else the book's ID. */
export function exportRuleset(loaded: LoadedCatalogue, catalogueId: string) {
  const faction = soleVsFaction(loaded, catalogueId)
  if (!faction) return catalogueId
  const edition = editionOf(catalogueId)
  return edition ? `${edition}~${faction}` : faction
}

/** The stored book IDs a ruleset can name: itself, then each book the frozen map files under it as a VS Data faction. */
export function rulesetCatalogueIds(ruleset: string) {
  const edition = editionOf(ruleset)
  const faction = bookOf(ruleset)
  const filed = [...idsIn(books, edition)].flatMap(([book, id]) => (id === faction ? [edition ? `${edition}~${book}` : book] : []))
  return [ruleset, ...filed]
}
