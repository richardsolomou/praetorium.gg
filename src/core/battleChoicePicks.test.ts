import { expect, it } from 'vitest'
import { unitPicksOf, withUnitPicks } from './battleChoicePicks'

it('applies a pick made on a Leader to the Bodyguard it is attached to', () => {
  const placed = [{}, { attachedTo: 0 }]
  const units = withUnitPicks({}, placed, placed, 1, 'Noospheric Transference', ['Halo Override'])
  expect(unitPicksOf(units, placed, placed, 0, 'Noospheric Transference')).toEqual(['Halo Override'])
})

it('keeps a Bodyguard’s clear, made once its Leaders fell, when a Leader is brought back', () => {
  const fielded = [{}, { attachedTo: 0 }, { attachedTo: 0 }]
  const ordered = withUnitPicks({}, fielded, fielded, 0, 'Order', ['Take Aim!'])
  const cleared = withUnitPicks(ordered, fielded, [{}, {}, {}], 0, 'Order', [])
  expect(unitPicksOf(cleared, fielded, [{}, { attachedTo: 0 }, {}], 0, 'Order')).toBeUndefined()
})

it('lets a Loyal Protector cut off by its Command Squad clear its pick while the Bodyguard keeps the unit’s', () => {
  // A Bodyguard led by a Command Squad, which a Loyal Protector joined, and by another Leader.
  const fielded = [{}, { attachedTo: 0 }, { attachedTo: 1 }, { attachedTo: 0 }]
  // The Command Squad falls, cut from both ends, so the Loyal Protector stands alone.
  const standing = [{}, {}, {}, { attachedTo: 0 }]
  const ordered = withUnitPicks({}, fielded, fielded, 3, 'Order', ['Take Aim!'])
  expect(unitPicksOf(ordered, fielded, standing, 2, 'Order')).toEqual(['Take Aim!'])

  const cleared = withUnitPicks(ordered, fielded, standing, 2, 'Order', [])
  expect([unitPicksOf(cleared, fielded, standing, 2, 'Order'), unitPicksOf(cleared, fielded, standing, 3, 'Order')]).toEqual([
    undefined,
    ['Take Aim!'],
  ])
})
