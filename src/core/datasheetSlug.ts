import { countBy } from './collections'
import { currentEntryId } from './retiredCatalogueIds'

export type DatasheetPage = { id: string; slug: string }

const idSuffix = (id: string) => `-${id.slice(0, 8)}`

/** A datasheet's page slug: its name, told apart by an id prefix while another page in the book shares it. */
export const datasheetSlugFor = (base: string, id: string, shared: boolean) => (shared ? `${base}${idSuffix(id)}` : base)

/**
 * One of a book's datasheets as its slug is read: the slug of its own name, the slug of the name it is told apart from
 * others by (`shares`, its own where omitted), and whether the book prints its page.
 */
export type BookDatasheet = { id: string; base: string; shares?: string; page: boolean }

/**
 * Each of a book's datasheets' slugs, by entry ID, and the pages it prints: a datasheet's name, told apart by an id prefix
 * where another of the book's datasheets shares that name. A page counts only the book's other pages, so a copy of it the
 * book imports cannot move its address.
 */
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
    if (datasheet.page) pages.push({ id: datasheet.id, slug })
  }
  return { byEntry, pages }
}

/** Every shape of suffix `datasheetSlugFor` takes from a catalogue entry id, such as `d7e1-13b` from `d7e1-13bb-2177-b6bc`. */
const ENTRY_ID_SUFFIX =
  /-(?:[0-9a-f]{4}-[0-9a-f]{3}|[0-9a-f]{3}-[0-9a-f]{4}|[0-9a-f]{3}-[0-9a-f]{3}-|[0-9a-f]{2}-[0-9a-f]{4}-|pc-[0-9a-f]{5})$/

const baseOf = (page: DatasheetPage) => (page.slug.endsWith(idSuffix(page.id)) ? page.slug.slice(0, -idSuffix(page.id).length) : page.slug)

/**
 * The page a published datasheet address names. A slug gains or loses its id suffix as same-named
 * datasheets come and go between catalogue updates, and an upstream entry can change id, so either
 * form keeps resolving, a retired entry id names its replacement, a suffix naming no current page falls back to its name, and a name several
 * pages share names none of them.
 */
export function datasheetPageBySlug<T extends DatasheetPage>(pages: readonly T[], slug: string): T | null {
  const current = currentEntryId(slug)
  const exact = pages.find((page) => page.slug === slug || page.id === slug || page.id === current)
  if (exact) return exact
  const suffixed = pages.find((page) => `${baseOf(page)}${idSuffix(page.id)}` === slug)
  if (suffixed) return suffixed
  const name = slug.replace(ENTRY_ID_SUFFIX, '')
  const named = pages.filter((page) => baseOf(page) === name)
  return new Set(named.map((page) => page.id)).size === 1 ? named[0]! : null
}
