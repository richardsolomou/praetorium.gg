import { cachedIn, remember } from '../core/collections'
import type { VsAttachment } from '../core/attach'
import { routeSlug } from '../core/slug'
import { bookDatasheetSlugs, datasheetPageBySlug } from '../core/datasheetSlug'
import { compareText, plainDashes } from '../core/text'
import { factionDisplayName } from './factionNames'
import type { VsRosterData } from './vsDataLegality'
import { vsCurrentOf } from './vsCurrent'
import { recordedDetachments, vsPageUnitsIn, vsReferenceUnitsIn, vsUnitName } from './vsDataOffers'
import { frozenDatasheetName } from './frozenNames'
import type { VsLoaded } from './vsLoaded'
import { type CatalogueEdition, editionCatalogueId } from '../core/catalogueEdition'
import rawBookNames from '../../catalogue/legacy-ids/book-names.json' with { type: 'json' }
type CatalogueReference = { id: string; name: string; datasheets: number; detachments: number }
type DetachmentOptions = { wrapperId: string; groupId: string; options: DetachmentOption[] }
type DetachmentOption = { id: string; name: string; disposition: string | null }
export type LoadedCatalogue = VsLoaded & {
  /** The data revision every roster and battle must pin, so two clients agree on legality. */
  revision: string
  /** Who each datasheet may join by VS Data's attachment records, by the entry IDs saved lists hold. */
  attachments?: Readonly<Record<string, VsAttachment>>
  factions: { id: string; name: string; references: CatalogueReference[] }[]
  detachments: Map<string, DetachmentOptions>
  /**
   * The base rules version a catalogue loaded without its own `edition` serves, which its plain book IDs read as: its
   * factions are named for it rather than for the field manual its points source was scraped from.
   */
  servedEdition?: Pick<CatalogueEdition, 'id' | 'name'>
}
export const DISPOSITIONS = new Set(['take-and-hold', 'disruption', 'purge-the-foe', 'priority-assets', 'reconnaissance'])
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
 * A rules version read from VS Data alone, as the service and a device read every one (`loadCatalogue`,
 * `buildConstruction`): VS Data's books and Detachments (`vsOnlyBooks`) and its attachments. The books carry the rules
 * version's own book IDs where it is loaded as one, as a tree loaded for one named its books.
 */
export function treelessCatalogue(loaded: VsLoaded, revision: string): LoadedCatalogue {
  const { vsRoster, edition } = loaded
  const books = vsRoster?.construction ? vsOnlyBooks(vsRoster) : { factions: [], detachments: new Map<string, DetachmentOptions>() }
  const own = (id: string) => (edition ? editionCatalogueId(edition.id, id) : id)
  return {
    ...loaded,
    revision,
    ...(vsRoster ? { attachments: vsRoster.attachments } : {}),
    factions: books.factions.map((faction) => ({
      ...faction,
      id: own(faction.id),
      references: faction.references.map((reference) => ({ ...reference, id: own(reference.id) })),
    })),
    detachments: new Map([...books.detachments].map(([id, options]) => [own(id), options])),
    // A download whose roster data predates its construction is refused before it is built (`OutdatedDownload`).
    ...(vsRoster?.construction && vsRoster.rulesVersion ? { vs: vsCurrentOf(vsRoster, vsRoster.rulesVersion) } : {}),
  }
}

const bookIdSets = new WeakMap<LoadedCatalogue, ReadonlySet<string>>()
/**
 * The books a catalogue holds, by the IDs a saved list names them by: VS Data's, named by the frozen book map
 * (`catalogue/legacy-ids/books.json`, `vsOnlyBooks`).
 */
export const bookIdsOf = (loaded: LoadedCatalogue): ReadonlySet<string> =>
  remember(bookIdSets, loaded, () => new Set(loaded.factions.map((faction) => faction.id)))

/**
 * Whether a datasheet belongs on this faction's public discovery surfaces: where VS Data's records place its page
 * (`vsReferenceUnitsIn`). An army can offer allied units from another faction; the roster picker keeps all offers.
 */
export function isReferenceDatasheet(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  return vsReferenceUnitsIn(loaded, catalogueId).some((unit) => unit.entryId === entryId)
}
type DatasheetSlugs = ReturnType<typeof bookDatasheetSlugs>
const datasheetSlugCache = new WeakMap<LoadedCatalogue, Map<string, DatasheetSlugs>>()
/** Slugs for a whole book at once: collision detection is per book, not per entry. */
function datasheetSlugsFor(loaded: LoadedCatalogue, catalogueId: string): DatasheetSlugs {
  return cachedIn(datasheetSlugCache, loaded, catalogueId, () => treelessSlugsOf(loaded, catalogueId))
}
/**
 * Slugs for a book of a catalogue that holds no BSData books, which no tree names: each unit the book offers
 * (`vsPageUnitsIn`) goes by the name the frozen map keeps for its entry ID, as the tree slugged it, so an address a
 * player saved still names it whatever VS Data now calls it. A unit only VS Data defines has no frozen name: one whose
 * page the book prints goes by its VS Data name with plain hyphens, as its page prints it, and any other by its entry ID,
 * as the tree slugged it. Its pages are those `vsReferenceUnitsIn` prints, which the server routes and search link by
 * these slugs.
 */
function treelessSlugsOf(loaded: LoadedCatalogue, catalogueId: string): DatasheetSlugs {
  const pages = new Set(vsReferenceUnitsIn(loaded, catalogueId).map(({ entryId }) => entryId))
  return bookDatasheetSlugs(
    vsPageUnitsIn(loaded, catalogueId).map(({ entryId, unit }) => ({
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
    routeSlug(frozenDatasheetName(rulesVersionOf(loaded), entryId) ?? entryId)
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
/** The address of the page a book prints for one of its datasheets (`isReferenceDatasheet`). */
export function ownReferenceRoute(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const faction = loaded.factions.find((candidate) => candidate.id === catalogueId)
  if (!faction || !isReferenceDatasheet(loaded, catalogueId, entryId)) return null
  return {
    catalogueId: loaded.edition ? faction.id : routeSlug(factionDisplayName(faction.name)),
    slug: datasheetSlug(loaded, catalogueId, entryId),
  }
}
