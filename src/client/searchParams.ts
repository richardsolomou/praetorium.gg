import { facetText, parseDay, parseFacet, PERIODS, type Facet, type FacetAddress, type PeriodFilter } from '../core/listFilter'

/** The router parses `?flag=true` to a boolean. */
export const searchFlag = (value: unknown) => value === true || value === 'true'

/** Undefined when empty, longer than `max`, or not text at all. */
export const searchText = (value: unknown, max = Infinity) =>
  typeof value === 'string' && value && value.length <= max ? value : undefined

/** An excluded mark with nothing after it, as in `!`, excludes nothing, and the server refuses it. */
function addressFacet(raw: unknown) {
  const facet = parseFacet(raw)
  const out = facet?.out.filter(Boolean) ?? []
  return facet && (facet.in.length || out.length || facet.all) ? { ...facet, out } : undefined
}

/** Written in one form, leaving out anything unreadable. */
export function facetSearch<Key extends string>(search: Record<string, unknown>, keys: readonly Key[]) {
  return Object.fromEntries(
    keys.flatMap((key) => {
      const text = facetText(addressFacet(search[key]))
      return text ? [[key, text]] : []
    }),
  ) as Partial<Record<Key, FacetAddress>>
}

export function facetsOf<Key extends string>(search: Partial<Record<Key, FacetAddress>>, keys: readonly Key[]) {
  return Object.fromEntries(
    keys.flatMap((key) => {
      const facet = addressFacet(search[key])
      return facet ? [[key, facet]] : []
    }),
  ) as Partial<Record<Key, Facet>>
}

export function periodSearch(search: Record<string, unknown>): PeriodFilter {
  const period = PERIODS.find((known) => known === search.period)
  if (period) return { period }
  const from = parseDay(search.from)
  const to = parseDay(search.to)
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) }
}
