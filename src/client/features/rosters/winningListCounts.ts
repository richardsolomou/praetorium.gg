import { countedOutOf, countFacets } from '../../../core/facetCounts'
import { facetMatches, type Facet } from '../../../core/listFilter'
import { WINNING_FACETS } from './rosterSearch'

type WinningFacet = (typeof WINNING_FACETS)[number]
type WinningFilters = Partial<Record<WinningFacet, Facet>>

/**
 * What each filter reads of a tournament list. A faction is chosen by the slug of any of its rules versions, and a
 * list carries every slug of its faction's family, so a choice or exclusion of one version reaches the whole family.
 */
export type WinningListFacts = Record<WinningFacet, readonly string[]>

/** The filters as lists read them: a faction slug the index does not name is left out, as though never chosen. */
export function winningListFilters(facets: WinningFilters, slugs: ReadonlySet<string>): WinningFilters {
  const known = (chosen: readonly string[]) => chosen.filter((slug) => slugs.has(slug))
  return facets.faction ? { ...facets, faction: { in: known(facets.faction.in), out: known(facets.faction.out) } } : facets
}

/** Whether a list is inside every filter, as `winningListFilters` reads them. */
export const winningListMatches = (list: WinningListFacts, filters: WinningFilters) =>
  WINNING_FACETS.every((key) => facetMatches(filters[key], list[key]))

/** How many lists each choice would show beside the other filters, as `winningListFilters` reads them. */
export const winningListCounts = (lists: readonly WinningListFacts[], filters: WinningFilters) =>
  countFacets(lists, { keys: WINNING_FACETS, chosen: filters, valuesOf: (list, key) => list[key] })

/** How many lists each filter's counts are out of. */
export const winningListTotals = (lists: readonly WinningListFacts[], filters: WinningFilters) =>
  countedOutOf(lists, { keys: WINNING_FACETS, chosen: filters, valuesOf: (list, key) => list[key] })

/**
 * How many lists each Detachment could have been taken by, beside the other filters: those of the factions offering it, by
 * Detachment slug with the slugs of those factions.
 */
export function listsOffering(
  lists: readonly WinningListFacts[],
  filters: WinningFilters,
  offeredBy: ReadonlyMap<string, ReadonlySet<string>>,
): Record<string, number> {
  const kept = lists.filter((list) => WINNING_FACETS.every((key) => key === 'detachment' || facetMatches(filters[key], list[key])))
  return Object.fromEntries(
    [...offeredBy].map(([detachment, factions]) => [
      detachment,
      kept.filter((list) => list.faction.some((faction) => factions.has(faction))).length,
    ]),
  )
}
