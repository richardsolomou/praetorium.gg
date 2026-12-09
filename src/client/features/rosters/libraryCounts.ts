import { countFacets, countMatching, type FacetCounting } from '../../../core/facetCounts'
import type { Facet } from '../../../core/listFilter'
import { LIBRARY_FACETS } from './rosterSearch'

type LibraryFacet = (typeof LIBRARY_FACETS)[number]

/**
 * A list in the library as its filters read it. A filter's facts are missing while they load, or while nothing has
 * asked for them yet, such as the price of a list no filter has needed.
 */
export type LibraryCountRow = {
  id: string
  baseRosterId: string | null
  facts: Partial<Record<LibraryFacet, readonly string[]>>
}

/** Each filter's count, missing while it is unknown, and each tag chip's, the open tag replaced by the chip's own. */
export type LibraryCounts = {
  filters: Partial<Record<LibraryFacet, Record<string, number>>>
  tags: { all?: number; byTag?: Record<string, number> }
}

/**
 * How many lists each choice on Mine would show beside the search and the other filters. The rows are every list the
 * search and period keep, archived ones included, so a tag only archived lists carry can still be opened.
 */
export function libraryCounts(rows: readonly LibraryCountRow[], facets: Partial<Record<LibraryFacet, Facet>>): LibraryCounts {
  const counting = (chosen: Partial<Record<LibraryFacet, Facet>>): FacetCounting<LibraryCountRow, LibraryFacet> => ({
    keys: LIBRARY_FACETS,
    chosen,
    valuesOf: (row, key) => row.facts[key],
  })
  // A chip opens its whole tag, or every list, so whatever the open tag rules out or asks for besides is left behind.
  const chips = { ...counting({ ...facets, tag: undefined }), countedAs: (row: LibraryCountRow) => row.baseRosterId ?? row.id }
  return {
    filters: countFacets(rows, counting(facets)),
    tags: { all: countMatching(rows, chips), byTag: countFacets(rows, chips).tag },
  }
}
