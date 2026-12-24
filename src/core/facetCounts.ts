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
  /**
   * Whether a row is inside one filter, where a list reads a filter otherwise than by the values it carries. A filter
   * asking for a single value the row carries, and ruling none out, must take the row: that count never asks.
   */
  fits?: (row: Row, key: Key, facet: Facet | undefined, values: readonly string[]) => boolean
  /** Rows counted as one, such as a list and its variants: each value counts the ones any of them matches once. */
  countedAs?: (row: Row) => string
  /** Whether a row reads as carrying nothing under a filter only because it is unknown: that filter's `countedOutOf` leaves it out. */
  unread?: (row: Row, key: Key) => boolean
}

const carriesChosen = (_row: unknown, _key: string, facet: Facet | undefined, values: readonly string[]) => facetMatches(facet, values)

type Read<Row, Key extends string> = {
  row: Row
  /** What the row carries under each filter, in the order of the counting's `keys`. */
  values: readonly (readonly string[] | undefined)[]
  /** The one filter that rules the row out, if any. */
  failing?: Key
  /** The chosen filters it cannot be read under yet. */
  unknown: readonly Key[]
}

const NO_FACET: Facet = { in: [], out: [] }

/** Each row read once: what every filter sees in it, the one filter that rules it out, and the chosen filters it awaits. */
function readRows<Row, Key extends string>(rows: readonly Row[], counting: FacetCounting<Row, Key>): Read<Row, Key>[] {
  const fits = counting.fits ?? carriesChosen
  const asked = counting.keys.flatMap((key, at) => (facetActive(counting.chosen[key]) ? [{ key, at, chosen: counting.chosen[key] }] : []))
  const read: Read<Row, Key>[] = []
  rows: for (const row of rows) {
    const values = counting.keys.map((key) => counting.valuesOf(row, key))
    let failing: Key | undefined
    const unknown: Key[] = []
    for (const { key, at, chosen } of asked) {
      const carried = values[at]
      if (carried === undefined) unknown.push(key)
      else if (!fits(row, key, chosen, carried)) {
        // A row two filters rule out counts under neither, whatever is still loading.
        if (failing) continue rows
        failing = key
      }
    }
    read.push({ row, values, failing, unknown })
  }
  return read
}

type FacetCounts<Key extends string> = Partial<Record<Key, Record<string, number>>>

/**
 * How many rows each value of each filter would leave beside every other filter in use, as `withCandidate` reads the
 * value. A filter is left out while a row its count could include awaits a fact, so a value still loading is never
 * counted as none.
 */
export const countFacets = <Row, Key extends string>(rows: readonly Row[], counting: FacetCounting<Row, Key>) =>
  countsOf(readRows(rows, counting), counting)

function countsOf<Row, Key extends string>(read: readonly Read<Row, Key>[], counting: FacetCounting<Row, Key>): FacetCounts<Key> {
  const { countedAs } = counting
  const fits = counting.fits ?? carriesChosen
  const counts: FacetCounts<Key> = {}
  facets: for (const [at, key] of counting.keys.entries()) {
    const own = counting.chosen[key]
    const alone = !own?.all && !own?.out.length
    // `last` is the row a value was last seen in, so one carrying it twice counts once without a set for every row.
    const tallies = new Map<string, { value: string; count: number; last: unknown; candidate: Facet; as?: Set<string> }>()
    const counted: { value: string; count: number }[] = []
    for (const { row, values, failing, unknown } of read) {
      if (failing && failing !== key) continue
      const carried = values[at]
      if (carried === undefined || unknown.some((other) => other !== key)) continue facets
      for (const value of carried) {
        let tally = tallies.get(value)
        if (!tally)
          tallies.set(value, (tally = { value, count: 0, last: undefined, candidate: alone ? NO_FACET : withCandidate(own, value) }))
        if (tally.last === row) continue
        tally.last = row
        if (!alone && !fits(row, key, tally.candidate, carried)) continue
        if (countedAs) {
          const as = countedAs(row)
          if (tally.as?.has(as)) continue
          tally.as = (tally.as ?? new Set()).add(as)
        }
        if (!tally.count) counted.push(tally)
        tally.count += 1
      }
    }
    counts[key] = Object.fromEntries(counted.map(({ value, count }) => [value, count]))
  }
  return counts
}

/** Tallies of separate rows added up, by value. */
export function addTallies(tallies: readonly Readonly<Record<string, number>>[]): Record<string, number> {
  const sum = new Map<string, number>()
  for (const tally of tallies) for (const [value, count] of Object.entries(tally)) sum.set(value, (sum.get(value) ?? 0) + count)
  return Object.fromEntries(sum)
}

/**
 * The `countFacets` of all rows from those of separate slices of them when rows are not `countedAs` one another.
 * A filter one slice left out, as a row in it awaits a fact, is left out of the whole.
 */
export function addFacetCounts<Key extends string>(keys: readonly Key[], slices: readonly FacetCounts<Key>[]): FacetCounts<Key> {
  const counts: FacetCounts<Key> = {}
  for (const key of keys) {
    const tallies: Record<string, number>[] = []
    for (const slice of slices) {
      const tally = slice[key]
      if (tally) tallies.push(tally)
    }
    if (tallies.length === slices.length) counts[key] = addTallies(tallies)
  }
  return counts
}

/**
 * How many rows each filter's counts are out of: those every other filter keeps, less what the filter itself rules out,
 * and holding all of its choices already made where it asks for all of them. A value's count over this is its share.
 */
export const countedOutOf = <Row, Key extends string>(rows: readonly Row[], counting: FacetCounting<Row, Key>) =>
  outOf(readRows(rows, counting), counting)

/** `countFacets` and `countedOutOf` from one reading of the rows. */
export function countFacetsOutOf<Row, Key extends string>(rows: readonly Row[], counting: FacetCounting<Row, Key>) {
  const read = readRows(rows, counting)
  return { counts: countsOf(read, counting), outOf: outOf(read, counting) }
}

function outOf<Row, Key extends string>(read: readonly Read<Row, Key>[], counting: FacetCounting<Row, Key>): Partial<Record<Key, number>> {
  const fits = counting.fits ?? carriesChosen
  const totals: Partial<Record<Key, number>> = {}
  for (const [at, key] of counting.keys.entries()) {
    const own = counting.chosen[key]
    const standing = own && { ...own, in: own.all ? own.in : [] }
    const standingAsked = facetActive(standing)
    let total = 0
    for (const { row, values, failing } of read) {
      if ((failing && failing !== key) || counting.unread?.(row, key)) continue
      const carried = values[at]
      if (!standingAsked || (carried !== undefined && fits(row, key, standing, carried))) total += 1
    }
    totals[key] = total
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
