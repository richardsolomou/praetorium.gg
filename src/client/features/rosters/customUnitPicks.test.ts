import { expect, it } from 'vitest'
import { typedTotal } from './customUnitPicks'

it('reads a typed total only once it is a whole number of points the stored list takes, so a partial entry saves nothing', () => {
  const typed = ['115', ' 85 ', '+90', '0', '1100', '', '-', '-5', '1.5', '1e3', '1101', 'ten']
  expect(typed.map((text) => typedTotal(text, 100))).toEqual([115, 85, 90, 0, 1100, null, null, null, null, null, null, null])
  // More than 1000 below what the unit costs is no customisation the list takes, though the total is no less than 0.
  expect(typedTotal('0', 1200)).toBeNull()
  expect(typedTotal('200', 1200)).toBe(200)
})
