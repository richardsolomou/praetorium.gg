import { countedOutOf, countFacets } from './facetCounts'
import { facetMatches, type Facet } from './listFilter'

/** Detachments are by slug, so one shared by several chapters is one choice; units are by datasheet id. */
export const WINNING_FACETS = ['faction', 'detachment', 'unit', 'disposition', 'record', 'players', 'legality'] as const

type WinningFacet = (typeof WINNING_FACETS)[number]
export type WinningFilters = Partial<Record<WinningFacet, Facet>>

/** A list carries every slug of its faction's family, so choosing or excluding one rules version reaches them all. */
export type WinningListFacts = Record<WinningFacet, readonly string[]>

/** A faction slug the index does not name is left out, as though never chosen. */
export function winningListFilters(facets: WinningFilters, slugs: ReadonlySet<string>): WinningFilters {
  const known = (chosen: readonly string[]) => chosen.filter((slug) => slugs.has(slug))
  return facets.faction ? { ...facets, faction: { in: known(facets.faction.in), out: known(facets.faction.out) } } : facets
}

export const winningListMatches = (list: WinningListFacts, filters: WinningFilters) =>
  WINNING_FACETS.every((key) => facetMatches(filters[key], list[key]))

export const winningListCounts = (lists: readonly WinningListFacts[], filters: WinningFilters) =>
  countFacets(lists, { keys: WINNING_FACETS, chosen: filters, valuesOf: (list, key) => list[key] })

export const winningListTotals = (lists: readonly WinningListFacts[], filters: WinningFilters) =>
  countedOutOf(lists, { keys: WINNING_FACETS, chosen: filters, valuesOf: (list, key) => list[key] })

/** By Detachment slug: beside the other filters, the lists of the factions offering it. */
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

/**
 * One choice finds the same lists whether any or all are asked for, but pressing a name beside it asks for both, so the
 * others are counted among the lists that take it.
 */
export function narrowing<Filters extends { detachment?: Facet | undefined; unit?: Facet | undefined }>(filters: Filters): Filters {
  const alone = (facet: Facet | undefined) => facet?.in.length === 1 && !facet.all
  if (!alone(filters.detachment) && !alone(filters.unit)) return filters
  const together = (facet: Facet | undefined) => (facet && alone(facet) ? { ...facet, all: true } : facet)
  return { ...filters, detachment: together(filters.detachment), unit: together(filters.unit) }
}
