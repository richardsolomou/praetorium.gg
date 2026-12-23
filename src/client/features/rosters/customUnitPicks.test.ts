import { expect, it } from 'vitest'
import { typedPoints } from './customUnitPicks'

it('reads typed points only once they are a whole number the stored list takes, so a partial entry saves nothing', () => {
  const typed = ['15', ' -15 ', '+5', '0', '-0', '1000', '-1000', '', '-', '1.5', '1e3', '1001', '-1001', 'ten']
  expect(typed.map(typedPoints)).toEqual([15, -15, 5, 0, 0, 1000, -1000, null, null, null, null, null, null, null])
})
