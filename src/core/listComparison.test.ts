import { expect, it } from 'vitest'
import { COMPARED_LISTS_MIN, type ListFigures, listSpreads, placingAmong } from './listComparison'

const lists = (units: readonly number[]): ListFigures[] =>
  units.map((count) => ({ units: count, models: 0, wounds: 0, objectiveControl: 0 }))

it('compares nothing with a sample too small to have a middle', () => {
  const few = Array.from({ length: COMPARED_LISTS_MIN - 1 }, () => 10)
  expect(listSpreads(lists(few))).toBeNull()
  expect(listSpreads(lists([...few, 10]))).not.toBeNull()
})

it('says "most" only of a value with at least three in four lists on the other side of it', () => {
  const values = [9, 5, 1, 7, 3, 10, 2, 8, 4, 6]
  const { units: spread } = listSpreads(lists(values))!
  expect(spread).toEqual({ min: 1, low: 3, high: 8, max: 10 })
  expect([0, 1, 2, 3, 8, 9, 10, 11].map((value) => placingAmong(value, spread))).toEqual([
    'below-all',
    'below-most',
    'below-most',
    'middle',
    'middle',
    'above-most',
    'above-most',
    'above-all',
  ])
  for (const value of [2, 9]) {
    const beyond = Math.max(values.filter((list) => list > value).length, values.filter((list) => list < value).length)
    expect(beyond / values.length).toBeGreaterThanOrEqual(0.75)
  }
})

it('places a value every list shares in the middle', () => {
  const { units: spread } = listSpreads(lists(Array.from({ length: 12 }, () => 10)))!
  expect([9, 10, 11].map((value) => placingAmong(value, spread))).toEqual(['below-all', 'middle', 'above-all'])
})
