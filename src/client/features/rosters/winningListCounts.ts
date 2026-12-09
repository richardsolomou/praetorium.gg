import { countFacets, tallyOf } from '../../../core/facetCounts'
import { facetMatches, type Facet } from '../../../core/listFilter'
import { WINNING_FACETS } from './rosterSearch'

type WinningFacet = (typeof WINNING_FACETS)[number]
type WinningFilters = Partial<Record<WinningFacet, Facet>>

/** What each filter reads of a tournament list: its faction by family, its detachments by slug. */
export type WinningListFacts = Record<WinningFacet, readonly string[]>

/** The filters as a list reads them: a faction chosen by the slug of any rules version stands for its whole family. */
export function winningListFilters(facets: WinningFilters, familyOfSlug: ReadonlyMap<string, string>): WinningFilters {
  const families = (slugs: readonly string[]) => slugs.flatMap((slug) => familyOfSlug.get(slug) ?? [])
  return facets.faction ? { ...facets, faction: { in: families(facets.faction.in), out: families(facets.faction.out) } } : facets
}

/** Whether a list is inside every filter, as `winningListFilters` reads them. */
export const winningListMatches = (list: WinningListFacts, filters: WinningFilters) =>
  WINNING_FACETS.every((key) => facetMatches(filters[key], list[key]))

/** How many lists each choice would show beside the other filters, a faction's under the slug it is chosen by. */
export function winningListCounts(
  lists: readonly WinningListFacts[],
  facets: WinningFilters,
  familyOfSlug: ReadonlyMap<string, string>,
): Partial<Record<WinningFacet, Record<string, number>>> {
  const counts = countFacets(lists, {
    keys: WINNING_FACETS,
    chosen: winningListFilters(facets, familyOfSlug),
    valuesOf: (list, key) => list[key],
  })
  const byFamily = counts.faction
  return {
    ...counts,
    faction: byFamily && Object.fromEntries([...familyOfSlug].map(([slug, family]) => [slug, tallyOf(byFamily, family)])),
  }
}
