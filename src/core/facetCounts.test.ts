import { expect, test } from 'vitest'
import { countFacets, countMatching } from './facetCounts'
import type { Facet } from './listFilter'

type Key = 'size' | 'tag' | 'legality'
type Row = { id: string; base?: string; facts: Partial<Record<Key, string[]>> }
const counting = (chosen: Partial<Record<Key, Facet>>, countedAs?: (row: Row) => string) => ({
  keys: ['size', 'tag', 'legality'] as const,
  chosen,
  valuesOf: (row: Row, key: Key) => row.facts[key],
  countedAs,
})
const row = (id: string, size: string, tags: string[], legality?: string, base?: string): Row => ({
  id,
  base,
  facts: { size: [size], tag: tags, ...(legality ? { legality: [legality] } : {}) },
})

test('a choice asking for any value counts on its own and keeps what its filter rules out', () => {
  const rows = [row('a', '2000', ['gt', 'paint']), row('b', '2000', ['casual'])]
  // `gt` stays out, as its list carries the excluded `paint`; `paint` itself counts as choosing it would show.
  expect(countFacets(rows, counting({ tag: { in: ['casual'], out: ['paint'] } })).tag).toEqual({ paint: 1, casual: 1 })
  expect(countFacets(rows, counting({ tag: { in: ['casual'], out: [] } })).tag).toEqual({ gt: 1, paint: 1, casual: 1 })
})

test('a value its own filter rules out counts the lists choosing it would show', () => {
  const rows = [row('a', '2000', ['gt']), row('b', '2000', ['casual'])]
  expect(countFacets(rows, counting({ tag: { in: [], out: ['gt'] } })).tag).toEqual({ gt: 1, casual: 1 })
})

test('a choice asking for every value counts with those already chosen', () => {
  const rows = [row('a', '2000', ['gt', 'casual']), row('b', '2000', ['gt'])]
  expect(countFacets(rows, counting({ tag: { in: ['gt'], out: [], all: true } })).tag).toEqual({ gt: 2, casual: 1 })
})

test('a list and its variants count once for each value any of them matches, even when the base does not', () => {
  const rows = [row('base', '1000', ['gt']), row('variant', '2000', ['gt'], undefined, 'base'), row('other', '2000', ['gt'])]
  const counts = countFacets(
    rows,
    counting({ size: { in: ['2000'], out: [] } }, (entry) => entry.base ?? entry.id),
  )
  expect(counts.tag).toEqual({ gt: 2 })
  expect(counts.size).toEqual({ '1000': 1, '2000': 2 })
})

test('a count waits while a list replacing its filter could let in has a fact still loading', () => {
  // Only `a`, inside every filter, was priced; `b` fails the size filter, so only the size count could let it in.
  const rows = [row('a', '2000', ['gt'], 'legal'), row('b', '1000', ['casual'])]
  const chosen = { size: { in: ['2000'], out: [] }, legality: { in: ['legal'], out: [] } }
  const counts = countFacets(rows, counting(chosen))
  expect(counts.size).toBeUndefined()
  expect(counts.tag).toEqual({ gt: 1 })
  expect(counts.legality).toEqual({ legal: 1 })
  expect(countMatching(rows, counting(chosen))).toBe(1)
})

test('a filter whose facts are still loading has no count, and narrows no other until it is chosen', () => {
  const rows = [row('a', '2000', ['gt']), row('b', '1000', ['casual'])]
  const counts = countFacets(rows, counting({ size: { in: ['2000'], out: [] } }))
  expect(counts.legality).toBeUndefined()
  expect(counts.tag).toEqual({ gt: 1 })
  expect(countFacets(rows, counting({ legality: { in: ['legal'], out: [] } })).tag).toBeUndefined()
})
