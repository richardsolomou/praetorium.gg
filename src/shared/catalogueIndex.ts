import { cachedIn, remember } from '../core/collections'
import {
  buildIndex,
  type Catalogue,
  type CatalogueFile,
  type CatalogueIndex,
  type Definition,
  importsOf,
  nameOf,
  targetOf,
} from '../core/catalogue'
import { hiddenByRules } from '../core/evaluate'
import { routeSlug } from '../core/slug'
import { bookDatasheetSlugs, datasheetPageBySlug } from '../core/datasheetSlug'
import { compareText, plainDashes } from '../core/text'
import { normalizedName } from '../core/name'
import { type FactionContent, type LoadedDatacards, noDatacards } from './datacards'
import { catalogueFactionName, factionDisplayName } from './factionNames'
import type { VsRosterData } from './vsDataLegality'
import { vsCurrentOf } from './vsCurrent'
import { holdsNoBsdataBooks, recordedDetachments, vsOnlyUnitsIn, vsReferenceUnitsIn, vsUnitName } from './vsDataOffers'
import { frozenDatasheetName } from './frozenNames'
import type { VsLoaded } from './vsLoaded'
import { type CatalogueEdition, editionCatalogueId } from '../core/catalogueEdition'
import rawBookNames from '../../catalogue/legacy-ids/book-names.json' with { type: 'json' }
type CatalogueReference = { id: string; name: string; datasheets: number; detachments: number }
type DetachmentOptions = { wrapperId: string; groupId: string; options: DetachmentOption[] }
type DetachmentOption = { id: string; name: string; disposition: string | null }
export type LoadedCatalogue = VsLoaded & {
  datacardExcludedCatalogueIds?: ReadonlySet<string>
  index: CatalogueIndex
  characteristicNames: Map<string, string>
  factions: { id: string; name: string; references: CatalogueReference[] }[]
  detachments: Map<string, DetachmentOptions>
  factionContents: Map<string, FactionContent>
  /**
   * The base rules version a catalogue loaded without its own `edition` serves, which its plain book IDs read as: its
   * factions are named for it rather than for the field manual its points source was scraped from.
   */
  servedEdition?: Pick<CatalogueEdition, 'id' | 'name'>
  /**
   * Game Datacards' cards: none on the server, which reads no card (`noDatacards`), and a device's own where its
   * download was saved before then.
   */
  datacards: LoadedDatacards
  /** The catalogue's own texts as the server read them from its files; a device's catalogue has none. */
  definitions?: DefinitionTexts
}
/**
 * The definitions' rules texts, which the catalogue holds as tokens: the files as read, each text's token, and the rules
 * and profiles holding it. Only the server holds them; what a text does is its VS Data record's, never its words'.
 */
export type DefinitionTexts = {
  /** Each file as the catalogue reads it, by where it was read from. */
  files: readonly { file: CatalogueFile; path: string }[]
  /** The token a string of the definitions, or a paragraph of one, is published as. */
  token: (raw: string) => string | null
  /** Every rules text the definitions hold, by `textKey`, whose facts a device downloads. */
  keys: () => Iterable<string>
  /**
   * Whether a text's words restore wounds or models, by `textKey`, so a rule VS Data types no heal for is reported as
   * healing the simulator leaves out rather than as none. TODO(vs-data#391): drop once VS Data types every heal.
   */
  restores: (key: string) => boolean
  /** The rules and profiles that hold a text, by `textKey`: each by its id and name, the entries it sits within and its catalogue. */
  holders?: (key: string) => readonly { id: string; name: string; within: readonly string[]; catalogue?: string }[]
  /** The whole texts a rule or profile prints, by `textKey` as they are shown, and every entry it sits within, by its id. */
  held?: (id: string) => { texts: readonly string[]; within: readonly string[] } | undefined
}
export const DISPOSITIONS = new Set(['take-and-hold', 'disruption', 'purge-the-foe', 'priority-assets', 'reconnaissance'])
const DETACHMENT_ENTRY = 'detachment'
export function catalogueFromIndex(
  index: CatalogueIndex,
  files: readonly CatalogueFile[],
  datacards: LoadedDatacards,
  vsRoster?: VsRosterData,
): LoadedCatalogue {
  const bsdataDetachments = detachmentsOf(files, index, vsRoster)
  const bsdataFactions = factionsIn(index, bsdataDetachments)
  // With no BSData books, as once the catalogue is gone, a rules version's books and Detachments are VS Data's, where its
  // release carries its records (a download published before it did reads as it always has).
  const vsOnly = !bsdataFactions.length && vsRoster?.construction ? vsOnlyBooks(vsRoster) : null
  return {
    index,
    characteristicNames: characteristicNamesOf(files),
    factions: vsOnly?.factions ?? bsdataFactions,
    detachments: vsOnly?.detachments ?? bsdataDetachments,
    factionContents: datacards.factions,
    datacards,
    ...(vsRoster ? { vsRoster } : {}),
  }
}
const bookNames = rawBookNames.names as Record<string, readonly string[]>

/**
 * A rules version's books and their Detachments read from VS Data alone, in the shapes the catalogue gives them, for a
 * catalogue that holds no BSData books. Its books are those the frozen book map files under a VS Data faction that BSData
 * last named under their own ID (a retired book is named only under the rules version that held it), each by that name.
 * A book's Detachments are those VS Data's records give it, as setup offers a current book's (`recordedDetachments`):
 * each by the ID a saved list holds it by, with the record's first force disposition; a book holds no wrapper to select
 * one through.
 */
export function vsOnlyBooks(vsRoster: VsRosterData): Pick<LoadedCatalogue, 'factions' | 'detachments'> {
  const records = vsRoster.construction.definitions
  const units = Object.values(records.unit ?? {})
  const vs = vsCurrentOf(vsRoster, vsRoster.rulesVersion ?? '')
  const none = { detachments: new Map<string, DetachmentOptions>() }
  const detachments = new Map<string, DetachmentOptions>()
  const factions: LoadedCatalogue['factions'] = []
  for (const [id, faction] of Object.entries(vsRoster.books)) {
    const name = bookNames[id]?.at(-1)
    if (id.includes('~') || !name || !records.faction?.[faction]) continue
    const options = recordedDetachments(none, vs, id) ?? []
    if (options.length) detachments.set(id, { wrapperId: '', groupId: '', options })
    const datasheets = units.filter((unit) => (unit.data as { faction?: string }).faction === faction).length
    factions.push({ id, name, references: [{ id, name, datasheets, detachments: options.length }] })
  }
  return { factions: factions.toSorted((left, right) => compareText(left.name, right.name)), detachments }
}

/**
 * The one thing a catalogue's index needs with no tree: the points cost type it prices in. A download of a rules version
 * with no tree carries these as its files, so a device builds the same index the service does.
 */
export const TREELESS_FILES: readonly CatalogueFile[] = [
  { gameSystem: { id: 'vs-only', name: 'VS only', costTypes: [{ id: 'pts', name: 'pts' }] } },
]

/**
 * A rules version read from VS Data alone, as a snapshot with no catalogue tree serves it (`loadCatalogue`): an index
 * that defines a points cost type and nothing else, so a reader that reaches for a book, datasheet or force of the
 * tree finds none, with VS Data's books and Detachments (`catalogueFromIndex`, `vsOnlyBooks`). They carry the rules
 * version's own book IDs where it is loaded as one, as a tree loaded for one names its books (`editionCatalogueFiles`),
 * and the index holds its attachments as a tree's does.
 */
export function treelessCatalogue(loaded: VsLoaded, revision: string): LoadedCatalogue {
  const { vsRoster, edition } = loaded
  const index = buildIndex(TREELESS_FILES, revision)
  const catalogue = catalogueFromIndex(index, TREELESS_FILES, noDatacards(), vsRoster)
  const own = (id: string) => (edition ? editionCatalogueId(edition.id, id) : id)
  return {
    ...loaded,
    ...catalogue,
    index: { ...index, ...(vsRoster ? { attachments: vsRoster.attachments, attachmentHosts: vsRoster.attachmentHosts } : {}) },
    factions: catalogue.factions.map((faction) => ({
      ...faction,
      id: own(faction.id),
      references: faction.references.map((reference) => ({ ...reference, id: own(reference.id) })),
    })),
    detachments: new Map([...catalogue.detachments].map(([id, options]) => [own(id), options])),
    // A download whose roster data predates its construction is refused before it is built (`OutdatedDownload`).
    ...(vsRoster?.construction && vsRoster.rulesVersion ? { vs: vsCurrentOf(vsRoster, vsRoster.rulesVersion) } : {}),
  }
}

/** Whether a rules version's files hold no book, as a download of one with no tree carries (`TREELESS_FILES`). */
export const holdsNoBook = (files: readonly CatalogueFile[]) => !files.some((file) => file.catalogue)

const bookIdSets = new WeakMap<LoadedCatalogue, ReadonlySet<string>>()
/**
 * The books a catalogue holds, by the IDs a saved list names them by: its tree's, and the books it serves, which with
 * no tree are VS Data's, named by the frozen book map (`catalogue/legacy-ids/books.json`, `vsOnlyBooks`).
 */
export const bookIdsOf = (loaded: LoadedCatalogue): ReadonlySet<string> =>
  remember(bookIdSets, loaded, () => new Set([...loaded.index.catalogues.keys(), ...loaded.factions.map((faction) => faction.id)]))

/** Characteristic type ids are defined inline throughout the source files. */
export function characteristicNamesOf(files: readonly CatalogueFile[]) {
  const names = new Map<string, string>()
  const visit = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(visit)
    if (!value || typeof value !== 'object') return
    const record = value as Record<string, unknown>
    if (typeof record.typeId === 'string' && typeof record.name === 'string' && typeof record.$text === 'string') {
      names.set(record.typeId, record.name)
    }
    Object.values(record).forEach(visit)
  }
  files.forEach(visit)
  return names
}
export function factionsIn(index: CatalogueIndex, detachments: Map<string, DetachmentOptions>) {
  return [...index.catalogues.values()]
    .filter((catalogue) => unitCount(index, catalogue.id) > 0)
    .map((catalogue) => ({
      id: catalogue.id,
      name: catalogue.name,
      references: [
        {
          id: catalogue.id,
          name: catalogue.name,
          datasheets: unitCount(index, catalogue.id),
          detachments: detachments.get(catalogue.id)?.options.length ?? 0,
        },
      ],
    }))
    .toSorted((left, right) => compareText(left.name, right.name))
}
/**
 * Each book's Detachments, in the catalogue's wrapper that a list selects them through, each with the force disposition
 * its rules version's VS Data release gives it, where VS Data has the Detachment.
 */
export function detachmentsOf(
  files: readonly CatalogueFile[],
  index: CatalogueIndex,
  vsRoster?: VsRosterData,
): Map<string, DetachmentOptions> {
  const books = new Map<string, Catalogue>()
  for (const file of files) if (file.catalogue) books.set(file.catalogue.id, file.catalogue)

  const found = new Map<string, DetachmentOptions>()
  for (const book of books.values()) {
    if (book.library) continue
    for (const source of [book, ...importsOf(book, books, index.definitions)]) {
      const wrapper = wrapperIn(source, index)
      if (!wrapper) continue
      const options = wrapper.options
        .filter((option) => !option.hidden && !hiddenByRules(option, index, { primaryCatalogueId: book.id }))
        .map((option) => ({
          id: option.id,
          name: nameOf(option, index.definitions),
          disposition: vsDisposition(vsRoster, option.id, dispositionOf(option, index)),
        }))
        .toSorted((left, right) => compareText(left.name, right.name))
      if (!options.length) continue
      found.set(book.id, { wrapperId: wrapper.wrapperId, groupId: wrapper.groupId, options })
      break
    }
  }
  return found
}
function wrapperIn(book: Catalogue, index: CatalogueIndex) {
  const roots: Definition[] = [...(book.selectionEntries ?? []), ...(book.sharedSelectionEntries ?? []), ...(book.entryLinks ?? [])]
  for (const wrapper of roots) {
    const target = targetOf(wrapper, index.definitions)
    if (target.type !== 'upgrade') continue
    if (!nameOf(wrapper, index.definitions).toLowerCase().startsWith(DETACHMENT_ENTRY)) continue
    for (const group of groupsOf(target)) {
      const inside = targetOf(group, index.definitions)
      const options = [...(inside.selectionEntries ?? []), ...(inside.entryLinks ?? [])]
      if (options.length) return { wrapperId: wrapper.id, groupId: group.id, options }
    }
  }
  return null
}
const groupsOf = (entry: Definition): Definition[] => [
  ...(entry.selectionEntryGroups ?? []),
  ...(entry.entryLinks ?? []).filter((link) => link.type === 'selectionEntryGroup'),
]
const dispositionOf = (option: Definition, index: CatalogueIndex) =>
  [...(option.categoryLinks ?? []), ...(targetOf(option, index.definitions).categoryLinks ?? [])]
    .map((link) => routeSlug(link.name ?? ''))
    .find((slug) => DISPOSITIONS.has(slug)) ?? null
/**
 * A Detachment's force disposition by its slug: one VS Data gives it, the catalogue's where it is among them, as a
 * Detachment can have several; the catalogue's where VS Data has not the Detachment.
 */
function vsDisposition(vsRoster: VsRosterData | undefined, optionId: string, catalogue: string | null) {
  const id = vsRoster?.detachments[optionId]
  const record = id ? vsRoster.construction.definitions.detachment?.[id] : undefined
  if (!record) return catalogue
  const given = ((record.data as { dispositions?: readonly string[] }).dispositions ?? []).map((pack) =>
    pack.slice(pack.lastIndexOf('.') + 1),
  )
  return catalogue && given.includes(catalogue) ? catalogue : (given[0] ?? null)
}
const unitCount = (index: CatalogueIndex, catalogueId: string) => index.datasheets.get(catalogueId)?.size ?? 0
export const datasheetsOf = (index: CatalogueIndex, catalogueId: string) => index.datasheets.get(catalogueId) ?? new Set<string>()
/**
 * Whether a datasheet belongs on this faction's public discovery surfaces.
 *
 * An army can offer allied units from another faction. Reference pages, global
 * search, and the simulator use the written Faction category or the defining
 * book as their canonical home. The roster picker deliberately keeps all offers. A catalogue that holds no BSData books
 * prints a unit's page where VS Data's records place it (`vsReferenceUnitsIn`).
 */
export function isReferenceDatasheet(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  if (holdsNoBsdataBooks(loaded)) return vsReferenceUnitsIn(loaded, catalogueId).some((unit) => unit.entryId === entryId)
  if (!datasheetsOf(loaded.index, catalogueId).has(entryId)) return false
  if (!loaded.index.definitions.has(entryId)) return false
  const factions = entryFactions(loaded, entryId)
  if (factions.size > 1) return true
  if (factions.size === 1) return factions.has(factionDisplayName(loaded.index.catalogues.get(catalogueId)?.name ?? ''))
  const owner = loaded.index.catalogueOf.get(entryId)
  return !owner || owner === catalogueId || !loaded.factions.some((faction) => faction.id === owner)
}
/** The factions an entry's own Faction categories name, among those the catalogue holds, by display name. */
export function entryFactions(loaded: LoadedCatalogue, entryId: string) {
  const entry = loaded.index.definitions.get(entryId)
  if (!entry) return new Set<string>()
  const target = targetOf(entry, loaded.index.definitions)
  return referenceFactionsOf(
    loaded,
    [...(entry.categoryLinks ?? []), ...(target.categoryLinks ?? [])].map((category) => category.name),
  )
}
const FACTION_CATEGORY = /^Faction:\s*(.+)$/i
const factionNamesCache = new WeakMap<LoadedCatalogue, ReadonlySet<string>>()
/** A datasheet genuinely filed under two factions stays visible on both pages. */
function referenceFactionsOf(loaded: LoadedCatalogue, categories: readonly (string | undefined)[]) {
  const factionNames = remember(
    factionNamesCache,
    loaded,
    () => new Set(loaded.factions.map((faction) => factionDisplayName(faction.name).toLowerCase())),
  )
  const candidates = new Set(
    categories.flatMap((category) => {
      const name = category?.match(FACTION_CATEGORY)?.[1]?.trim()
      if (!name) return []
      const canonical = catalogueFactionName(name)
      return factionNames.has(canonical.toLowerCase()) ? [canonical] : []
    }),
  )
  return candidates
}
type DatasheetSlugs = ReturnType<typeof bookDatasheetSlugs>
const datasheetSlugCache = new WeakMap<LoadedCatalogue, Map<string, DatasheetSlugs>>()
/** Slugs for a whole book at once: collision detection is per book, not per entry. */
function datasheetSlugsFor(loaded: LoadedCatalogue, catalogueId: string): DatasheetSlugs {
  return cachedIn(datasheetSlugCache, loaded, catalogueId, () =>
    holdsNoBsdataBooks(loaded) ? treelessSlugsOf(loaded, catalogueId) : datasheetSlugsOf(loaded, catalogueId),
  )
}
function datasheetSlugsOf(loaded: LoadedCatalogue, catalogueId: string): DatasheetSlugs {
  const ids = [...datasheetsOf(loaded.index, catalogueId)]
  return bookDatasheetSlugs(
    ids.map((id) => ({
      id,
      base: routeSlug(loaded.index.definitions.get(id)?.name ?? id),
      shares: routeSlug(nameOf(loaded.index.definitions.get(id) ?? { id }, loaded.index.definitions)),
      page: isReferenceDatasheet(loaded, catalogueId, id),
    })),
  )
}
/**
 * Slugs for a book of a catalogue that holds no BSData books, which no tree names: each unit the book offers
 * (`vsOnlyUnitsIn`) goes by the name the frozen map keeps for its entry ID, as the tree slugged it, so an address a
 * player saved still names it whatever VS Data now calls it. A unit only VS Data defines has no frozen name: one whose
 * page the book prints goes by its VS Data name with plain hyphens, as its page prints it, and any other by its entry ID,
 * as the tree slugged it. Its pages are those `vsReferenceUnitsIn` prints, which the server routes and search link by
 * these slugs.
 */
function treelessSlugsOf(loaded: LoadedCatalogue, catalogueId: string): DatasheetSlugs {
  const pages = new Set(vsReferenceUnitsIn(loaded, catalogueId).map(({ entryId }) => entryId))
  return bookDatasheetSlugs(
    vsOnlyUnitsIn(loaded, catalogueId).map(({ entryId, unit }) => ({
      id: entryId,
      base: routeSlug(
        frozenDatasheetName(rulesVersionOf(loaded), entryId) ?? (pages.has(entryId) ? plainDashes(vsUnitName(unit)) : entryId),
      ),
      page: pages.has(entryId),
    })),
  )
}
/** The rules version a catalogue is named for, which its frozen names are read in. */
const rulesVersionOf = (loaded: LoadedCatalogue) => loaded.edition?.id ?? loaded.servedEdition?.id
export function datasheetSlug(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  return (
    datasheetSlugsFor(loaded, catalogueId).byEntry.get(entryId) ??
    routeSlug(
      loaded.index.definitions.get(entryId)?.name ??
        (holdsNoBsdataBooks(loaded) ? frozenDatasheetName(rulesVersionOf(loaded), entryId) : undefined) ??
        entryId,
    )
  )
}
const pageSlugCache = new WeakMap<LoadedCatalogue, Map<string, ReadonlyMap<string, string>>>()
/** The page slug of each datasheet a book prints a page for, by entry ID. */
export const datasheetPageSlugs = (loaded: LoadedCatalogue, catalogueId: string): ReadonlyMap<string, string> =>
  cachedIn(
    pageSlugCache,
    loaded,
    catalogueId,
    () => new Map(datasheetSlugsFor(loaded, catalogueId).pages.map((page) => [page.id, page.slug])),
  )
/** The reference datasheet a page slug names, as `datasheetPageBySlug` resolves it. */
export function datasheetIdBySlug(loaded: LoadedCatalogue, catalogueId: string, slug: string) {
  return datasheetPageBySlug(datasheetSlugsFor(loaded, catalogueId).pages, slug)?.id ?? null
}
/** Prefer the datasheet's own reference page; imported entries fall back to an unambiguous named match. */
export function referenceDatasheetRoute(loaded: LoadedCatalogue, name: string, preferred?: { catalogueId: string; entryId: string }) {
  const own = preferred && ownReferenceRoute(loaded, preferred.catalogueId, preferred.entryId)
  return own ?? cachedIn(referenceDatasheetRouteCache, loaded, name, () => namedDatasheetRoute(loaded, name))
}
/** The address of the page a book prints for one of its datasheets (`isReferenceDatasheet`), with no named fallback. */
export function ownReferenceRoute(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const faction = loaded.factions.find((candidate) => candidate.id === catalogueId)
  if (!faction || !isReferenceDatasheet(loaded, catalogueId, entryId)) return null
  return {
    catalogueId: loaded.edition ? faction.id : routeSlug(factionDisplayName(faction.name)),
    slug: datasheetSlug(loaded, catalogueId, entryId),
  }
}
function namedDatasheetRoute(loaded: LoadedCatalogue, name: string) {
  const matches = (datasheetsByName(loaded).get(normalizedName(name)) ?? []).flatMap(({ catalogueId, entryId, faction }) =>
    isReferenceDatasheet(loaded, catalogueId, entryId)
      ? [
          {
            catalogueId: loaded.edition ? catalogueId : routeSlug(factionDisplayName(faction)),
            slug: datasheetSlug(loaded, catalogueId, entryId),
          },
        ]
      : [],
  )
  return matches.length === 1 ? matches[0]! : null
}
/**
 * Every book's datasheets by their normalized name, in book order, built once per catalogue: a route asked for by name
 * would otherwise walk every datasheet of every book, and a list's first price asks for each of its units'.
 */
const datasheetsByName = (loaded: LoadedCatalogue) =>
  remember(datasheetNameIndexes, loaded, () => {
    const byName = new Map<string, { catalogueId: string; entryId: string; faction: string }[]>()
    for (const faction of loaded.factions)
      for (const entryId of datasheetsOf(loaded.index, faction.id)) {
        const entry = loaded.index.definitions.get(entryId)
        if (!entry) continue
        const key = normalizedName(nameOf(entry, loaded.index.definitions))
        remember(byName, key, () => []).push({ catalogueId: faction.id, entryId, faction: faction.name })
      }
    return byName
  })
const datasheetNameIndexes = new WeakMap<LoadedCatalogue, Map<string, { catalogueId: string; entryId: string; faction: string }[]>>()
const referenceDatasheetRouteCache = new WeakMap<LoadedCatalogue, Map<string, { catalogueId: string; slug: string } | null>>()
