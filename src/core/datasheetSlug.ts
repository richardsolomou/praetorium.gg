import { countBy } from './collections'
import { listedEntryId, type ListedEntries } from './listedUnits'
import { currentEntryId } from './retiredCatalogueIds'
import { plainSlug } from './slug'

/** `name`, where a caller holds it, lets the plain spelling of an accented name find the page. */
export type DatasheetPage = { id: string; slug: string; name?: string }

const idSuffix = (id: string) => `-${id.slice(0, 8)}`

export const datasheetSlugFor = (base: string, id: string, shared: boolean) => (shared ? `${base}${idSuffix(id)}` : base)

/**
 * `base` is the slug of its own name, `shares` of the name it is told apart by (its own where omitted), and `page` whether
 * the book prints its page.
 */
export type BookDatasheet = { id: string; base: string; shares?: string; page: boolean; name?: string }

/** A page counts only the book's other pages, so a copy the book imports cannot move its address. */
export function bookDatasheetSlugs(datasheets: readonly BookDatasheet[]): { byEntry: Map<string, string>; pages: DatasheetPage[] } {
  const shares = (datasheet: BookDatasheet) => datasheet.shares ?? datasheet.base
  const pageCounts = countBy(
    datasheets.filter((datasheet) => datasheet.page),
    shares,
  )
  const counts = countBy(datasheets, shares)
  const byEntry = new Map<string, string>()
  const pages: DatasheetPage[] = []
  for (const datasheet of datasheets) {
    const shared = ((datasheet.page ? pageCounts : counts).get(shares(datasheet)) ?? 0) > 1
    const slug = datasheetSlugFor(datasheet.base, datasheet.id, shared)
    byEntry.set(datasheet.id, slug)
    if (datasheet.page) pages.push({ id: datasheet.id, slug, ...(datasheet.name === undefined ? {} : { name: datasheet.name }) })
  }
  return { byEntry, pages }
}

/** Matches suffixes such as `d7e1-13b` from `d7e1-13bb-2177-b6bc`. */
const ENTRY_ID_SUFFIX =
  /-(?:[0-9a-f]{4}-[0-9a-f]{3}|[0-9a-f]{3}-[0-9a-f]{4}|[0-9a-f]{3}-[0-9a-f]{3}-|[0-9a-f]{2}-[0-9a-f]{4}-|pc-[0-9a-f]{5})$/

const baseOf = (page: DatasheetPage) => (page.slug.endsWith(idSuffix(page.id)) ? page.slug.slice(0, -idSuffix(page.id).length) : page.slug)

/**
 * Suffixes come and go between catalogue updates, so either form keeps resolving: a retired id names its replacement, an
 * unknown suffix falls back to the name, and a name several units' pages share names none. Pages that are copies of one
 * unit (`listedAs`, from `listedAsIn`) share its name as one, which opens the copy the book lists. Last, the plain
 * spelling of a page's name finds it, where one unit alone has that spelling.
 */
export function datasheetPageBySlug<T extends DatasheetPage>(pages: readonly T[], slug: string, listedAs?: ListedEntries): T | null {
  const current = currentEntryId(slug)
  const exact = pages.find((page) => page.slug === slug || page.id === slug || page.id === current)
  if (exact) return exact
  const suffixed = pages.find((page) => `${baseOf(page)}${idSuffix(page.id)}` === slug)
  if (suffixed) return suffixed
  const name = slug.replace(ENTRY_ID_SUFFIX, '')
  const named = pages.filter((page) => baseOf(page) === name)
  if (named.length) return onlyPage(named, listedAs)
  return onlyPage(
    pages.filter((page) => page.name !== undefined && plainSlug(page.name) === slug),
    listedAs,
  )
}

function onlyPage<T extends DatasheetPage>(pages: readonly T[], listedAs: ListedEntries | undefined) {
  const units = new Set(pages.map((page) => listedEntryId(page.id, listedAs)))
  return units.size === 1 ? (pages.find((page) => units.has(page.id)) ?? pages[0]!) : null
}
