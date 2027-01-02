import { cachedIn, remember } from '../core/collections'
import type { VsAttachment } from '../core/attach'
import { routeSlug } from '../core/slug'
import { bookDatasheetSlugs, datasheetPageBySlug } from '../core/datasheetSlug'
import { compareText, plainDashes } from '../core/text'
import { factionDisplayName } from './factionNames'
import type { VsRosterData } from './vsDataLegality'
import { vsCurrentOf } from './vsCurrent'
import { listedAsIn, recordedDetachments, vsPageUnitsIn, vsReferenceUnitsIn, vsUnitName } from './vsDataOffers'
import { frozenDatasheetName } from './frozenNames'
import type { VsLoaded } from './vsLoaded'
import { type CatalogueEdition, editionCatalogueId } from '../core/catalogueEdition'
import rawBookNames from '../../catalogue/legacy-ids/book-names.json' with { type: 'json' }
type CatalogueReference = { id: string; name: string; datasheets: number; detachments: number }
type DetachmentOptions = { wrapperId: string; groupId: string; options: DetachmentOption[] }
export type DetachmentOption = { id: string; name: string; disposition: string | null }
export type LoadedCatalogue = VsLoaded & {
  /** Every roster and battle pins this, so two clients agree on legality. */
  revision: string
  /** By the entry IDs saved lists hold. */
  attachments?: Readonly<Record<string, VsAttachment>>
  factions: { id: string; name: string; references: CatalogueReference[] }[]
  detachments: Map<string, DetachmentOptions>
  /**
   * The base rules version a catalogue loaded without its own `edition` serves, which names its
   * factions rather than the field manual its points source was scraped from.
   */
  servedEdition?: Pick<CatalogueEdition, 'id' | 'name'>
}
export const DISPOSITIONS = new Set(['take-and-hold', 'disruption', 'purge-the-foe', 'priority-assets', 'reconnaissance'])
const bookNames = rawBookNames.names as Record<string, readonly string[]>

/**
 * The books are those the frozen map files under a VS Data faction and BSData last named under
 * their own ID, and their Detachments VS Data's (`recordedDetachments`), each by the ID a saved
 * list holds it by.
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
 * The service and a device both read every rules version so; the books carry the version's own book
 * IDs where it is loaded as one.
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
    // A download whose roster data predates its construction is refused before it is built
    // (`OutdatedDownload`).
    ...(vsRoster?.construction && vsRoster.rulesVersion ? { vs: vsCurrentOf(vsRoster, vsRoster.rulesVersion) } : {}),
  }
}

const bookIdSets = new WeakMap<LoadedCatalogue, ReadonlySet<string>>()
export const bookIdsOf = (loaded: LoadedCatalogue): ReadonlySet<string> =>
  remember(bookIdSets, loaded, () => new Set(loaded.factions.map((faction) => faction.id)))

/**
 * An army can offer allied units from another faction, whose page is that faction's, while the
 * roster picker keeps all offers.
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
 * A unit goes by its frozen name, so an address a player saved still names it whatever VS Data now
 * calls it; one only VS Data defines goes by its VS Data name where the book prints its page, else
 * by its entry ID.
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
      name: vsUnitName(unit),
    })),
  )
}
/** Frozen names are read in this version. */
const rulesVersionOf = (loaded: LoadedCatalogue) => loaded.edition?.id ?? loaded.servedEdition?.id
export function datasheetSlug(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  return (
    datasheetSlugsFor(loaded, catalogueId).byEntry.get(entryId) ??
    routeSlug(frozenDatasheetName(rulesVersionOf(loaded), entryId) ?? entryId)
  )
}
const pageSlugCache = new WeakMap<LoadedCatalogue, Map<string, ReadonlyMap<string, string>>>()
export const datasheetPageSlugs = (loaded: LoadedCatalogue, catalogueId: string): ReadonlyMap<string, string> =>
  cachedIn(
    pageSlugCache,
    loaded,
    catalogueId,
    () => new Map(datasheetSlugsFor(loaded, catalogueId).pages.map((page) => [page.id, page.slug])),
  )
export function datasheetIdBySlug(loaded: LoadedCatalogue, catalogueId: string, slug: string) {
  const listedAs = Object.fromEntries(listedAsIn(loaded, catalogueId))
  return datasheetPageBySlug(datasheetSlugsFor(loaded, catalogueId).pages, slug, listedAs)?.id ?? null
}
export function ownReferenceRoute(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const faction = loaded.factions.find((candidate) => candidate.id === catalogueId)
  if (!faction || !isReferenceDatasheet(loaded, catalogueId, entryId)) return null
  return {
    catalogueId: loaded.edition ? faction.id : routeSlug(factionDisplayName(faction.name)),
    slug: datasheetSlug(loaded, catalogueId, entryId),
  }
}
