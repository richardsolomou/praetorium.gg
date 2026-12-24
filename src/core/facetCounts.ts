import { facetActive, facetMatches, type Facet } from './listFilter'

/**
 * The facet a candidate value makes of its filter's own choices: one asking for any of them asks for the candidate
 * alone, one asking for all of them adds it to those already chosen. What the filter rules out stays either way, except
 * the candidate itself, which choosing it takes out of the exclusions.
 */
export function withCandidate(own: Facet | undefined, value: string): Facet {
  const out = (own?.out ?? []).filter((excluded) => excluded !== value)
  return own?.all ? { ...own, in: [...own.in, value], out } : { in: [value], out }
}

/** A value's count in a tally, nought when absent, whatever the value is named, `__proto__` included. */
export const tallyOf = (tally: Readonly<Record<string, number>>, value: string) => (Object.hasOwn(tally, value) ? tally[value]! : 0)

/** How a list's rows are counted under its filters. The caller says what each filter reads; the counting is the same everywhere. */
export type FacetCounting<Row, Key extends string> = {
  keys: readonly Key[]
  chosen: Partial<Record<Key, Facet | undefined>>
  /** What a row carries under a filter, or `undefined` while that is still loading: it is unknown, not empty. */
  valuesOf: (row: Row, key: Key) => readonly string[] | undefined
  /** Whether a row is inside one filter, where a list reads a filter otherwise than by the values it carries. */
  fits?: (row: Row, key: Key, facet: Facet | undefined, values: readonly string[]) => boolean
  /** Rows counted as one, such as a list and its variants: each value counts the ones any of them matches once. */
  countedAs?: (row: Row) => string
}

const carriesChosen = (_row: unknown, _key: string, facet: Facet | undefined, values: readonly string[]) => facetMatches(facet, values)

type Read<Row, Key extends string> = {
  row: Row
  values: Partial<Record<Key, readonly string[]>>
  /** The one filter that rules the row out, if any. */
  failing?: Key
  /** The chosen filters it cannot be read under yet. */
  unknown: readonly Key[]
}

/** Each row read once: what every filter sees in it, the one filter that rules it out, and the chosen filters it awaits. */
function readRows<Row, Key extends string>(rows: readonly Row[], counting: FacetCounting<Row, Key>): Read<Row, Key>[] {
  const fits = counting.fits ?? carriesChosen
  return rows.flatMap((row) => {
    const values: Partial<Record<Key, readonly string[]>> = {}
    const failing: Key[] = []
    const unknown: Key[] = []
    for (const key of counting.keys) {
      const carried = counting.valuesOf(row, key)
      values[key] = carried
      const chosen = counting.chosen[key]
      if (!facetActive(chosen)) continue
      if (carried === undefined) unknown.push(key)
      else if (!fits(row, key, chosen, carried)) failing.push(key)
    }
    // A row two filters rule out counts under neither, whatever is still loading.
    return failing.length > 1 ? [] : [{ row, values, failing: failing[0], unknown }]
  })
}

/**
 * How many rows each value of each filter would leave beside every other filter in use, as `withCandidate` reads the
 * value. A filter is left out while a row its count could include awaits a fact, so a value still loading is never
 * counted as none.
 */
export function countFacets<Row, Key extends string>(
  rows: readonly Row[],
  counting: FacetCounting<Row, Key>,
): Partial<Record<Key, Record<string, number>>> {
  const fits = counting.fits ?? carriesChosen
  const read = readRows(rows, counting)
  const counts: Partial<Record<Key, Record<string, number>>> = {}
  facets: for (const key of counting.keys) {
    const counted = new Map<string, Set<unknown>>()
    for (const { row, values, failing, unknown } of read) {
      if (failing && failing !== key) continue
      const carried = values[key]
      if (carried === undefined || unknown.some((other) => other !== key)) continue facets
      for (const value of new Set(carried)) {
        if (!fits(row, key, withCandidate(counting.chosen[key], value), carried)) continue
        const seen = counted.get(value) ?? new Set()
        counted.set(value, seen.add(counting.countedAs ? counting.countedAs(row) : row))
      }
    }
    counts[key] = Object.fromEntries([...counted].map(([value, seen]) => [value, seen.size]))
  }
  return counts
}

/**
 * How many rows each filter's counts are out of: those every other filter keeps, less what the filter itself rules out,
 * and holding all of its choices already made where it asks for all of them. A value's count over this is its share.
 */
export function countedOutOf<Row, Key extends string>(
  rows: readonly Row[],
  counting: FacetCounting<Row, Key>,
): Partial<Record<Key, number>> {
  const fits = counting.fits ?? carriesChosen
  const read = readRows(rows, counting)
  const totals: Partial<Record<Key, number>> = {}
  for (const key of counting.keys) {
    const own = counting.chosen[key]
    const standing = own && { ...own, in: own.all ? own.in : [] }
    totals[key] = read.filter(({ row, values, failing }) => {
      if (failing && failing !== key) return false
      const carried = values[key]
      return !facetActive(standing) || (carried !== undefined && fits(row, key, standing, carried))
    }).length
  }
  return totals
}

/** How many rows every chosen filter keeps, or `undefined` while a row they might keep awaits a fact. */
export function countMatching<Row, Key extends string>(rows: readonly Row[], counting: FacetCounting<Row, Key>): number | undefined {
  const kept = new Set<unknown>()
  for (const { row, failing, unknown } of readRows(rows, counting)) {
    if (failing) continue
    if (unknown.length) return undefined
    kept.add(counting.countedAs ? counting.countedAs(row) : row)
  }
  return kept.size
}
