import { expect, test } from 'vitest'
import { facetMatches, facetText, parseFacet } from './listFilter'

test('a facet asking for every value keeps asking after a round trip through the address', () => {
  expect(parseFacet(facetText({ in: ['*a', 'b'], out: ['c'], all: true }))).toEqual({ in: ['*a', 'b'], out: ['c'], all: true })
})

test('a facet asking for every value drops a row missing one of them', () => {
  expect(facetMatches({ in: ['stompa', 'boyz'], out: [], all: true }, ['stompa'])).toBe(false)
})

test('a facet asking for every value keeps asking once its last choice is cleared', () => {
  expect(parseFacet(facetText({ in: [], out: [], all: true }))).toEqual({ in: [], out: [], all: true })
})
