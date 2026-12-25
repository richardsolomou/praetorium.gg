import { facetActive, facetMatches, type Facet } from './listFilter'

/**
 * An any-of filter asks for the candidate alone and an all-of one adds it to those chosen; exclusions stay, except the
 * candidate's own.
 */
export function withCandidate(own: Facet | undefined, value: string): Facet {
  const out = (own?.out ?? []).filter((excluded) => excluded !== value)
  return own?.all ? { ...own, in: [...own.in, value], out } : { in: [value], out }
}

/** `hasOwn` so a value named `__proto__` still counts as nought. */
export const tallyOf = (tally: Readonly<Record<string, number>>, value: string) => (Object.hasOwn(tally, value) ? tally[value]! : 0)

export type FacetCounting<Row, Key extends string> = {
  keys: readonly Key[]
  chosen: Partial<Record<Key, Facet | undefined>>
  /** `undefined` while that is still loading: it is unknown, not empty. */
  valuesOf: (row: Row, key: Key) => readonly string[] | undefined
  /**
   * For filters read otherwise than by the values a row carries; it must accept a row carrying the one value asked for, as
   * that count never asks.
   */
  fits?: (row: Row, key: Key, facet: Facet | undefined, values: readonly string[]) => boolean
  /** Groups rows counted as one, such as a list and its variants. */
  countedAs?: (row: Row) => string
  /** True when a row carries nothing only because it is unknown, so `countedOutOf` leaves it out. */
  unread?: (row: Row, key: Key) => boolean
}

const carriesChosen = (_row: unknown, _key: string, facet: Facet | undefined, values: readonly string[]) => facetMatches(facet, values)

type Read<Row, Key extends string> = {
  row: Row
  /** In the order of the counting's `keys`. */
  values: readonly (readonly string[] | undefined)[]
  failing?: Key
  unknown: readonly Key[]
}

const NO_FACET: Facet = { in: [], out: [] }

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

/** A filter is left out while a row its count could include awaits a fact, so a value still loading is never counted as none. */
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

export function addTallies(tallies: readonly Readonly<Record<string, number>>[]): Record<string, number> {
  const sum = new Map<string, number>()
  for (const tally of tallies) for (const [value, count] of Object.entries(tally)) sum.set(value, (sum.get(value) ?? 0) + count)
  return Object.fromEntries(sum)
}

/** Only for rows not `countedAs` one another; a filter one slice left out is left out of the whole. */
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
 * The rows every other filter keeps, less what the filter itself rules out, and holding all its choices where it asks for
 * all; a value's count over this is its share.
 */
export const countedOutOf = <Row, Key extends string>(rows: readonly Row[], counting: FacetCounting<Row, Key>) =>
  outOf(readRows(rows, counting), counting)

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

/** `undefined` while a row they might keep awaits a fact. */
export function countMatching<Row, Key extends string>(rows: readonly Row[], counting: FacetCounting<Row, Key>): number | undefined {
  const kept = new Set<unknown>()
  for (const { row, failing, unknown } of readRows(rows, counting)) {
    if (failing) continue
    if (unknown.length) return undefined
    kept.add(counting.countedAs ? counting.countedAs(row) : row)
  }
  return kept.size
}
