import { expect, it } from 'vitest'
import { unitPicksOf, withUnitPicks } from './battleChoicePicks'

it('applies a pick made on a Leader to the Bodyguard it is attached to', () => {
  const placed = [{}, { attachedTo: 0 }]
  const units = withUnitPicks({}, placed, placed, 1, 'Noospheric Transference', ['Halo Override'])
  expect(unitPicksOf(units, placed, placed, 0, 'Noospheric Transference')).toEqual(['Halo Override'])
})

it('keeps a Bodyguard’s clear while its cut-off Loyal Protector picks again', () => {
  const fielded = [{}, { attachedTo: 0 }, { attachedTo: 1 }, { attachedTo: 0 }]
  const standing = [{}, {}, {}, { attachedTo: 0 }]
  const ordered = withUnitPicks({}, fielded, fielded, 0, 'Order', ['Take Aim!'])
  const cleared = withUnitPicks(ordered, fielded, standing, 0, 'Order', [])
  const advanced = withUnitPicks(cleared, fielded, standing, 2, 'Order', ['Move! Move! Move!'])
  expect(unitPicksOf(advanced, fielded, standing, 3, 'Order')).toBeUndefined()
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

it('gives a Command Squad brought back the Order its Loyal Protector picked while it was down', () => {
  const fielded = [{}, { attachedTo: 0 }, { attachedTo: 1 }, { attachedTo: 0 }]
  const ordered = withUnitPicks({}, fielded, fielded, 0, 'Order', ['Take Aim!'])
  // The Command Squad falls and the Loyal Protector, cut off, takes another Order.
  const advanced = withUnitPicks(ordered, fielded, [{}, {}, {}, { attachedTo: 0 }], 2, 'Order', ['Move! Move! Move!'])
  // The Bodyguard falls too, then only the Command Squad's loss is undone: it stands again with its Loyal Protector.
  const rejoined = [{}, {}, { attachedTo: 1 }, {}]
  expect([unitPicksOf(advanced, fielded, rejoined, 1, 'Order'), unitPicksOf(advanced, fielded, rejoined, 3, 'Order')]).toEqual([
    ['Move! Move! Move!'],
    ['Take Aim!'],
  ])
})

it('still reads a pick kept under a Leader’s own place for the whole unit and each part cut from it', () => {
  const fielded = [{}, { attachedTo: 0 }, { attachedTo: 0 }]
  // As picks were kept before they followed the unit: under the Leader they were made on.
  const units = { '2:Order': ['Take Aim!'] }
  const cut = [{}, {}, {}]
  expect([0, 1, 2].map((place) => unitPicksOf(units, fielded, cut, place, 'Order'))).toEqual([['Take Aim!'], ['Take Aim!'], ['Take Aim!']])
  // Picking for the whole unit replaces it.
  expect(withUnitPicks(units, fielded, fielded, 1, 'Order', ['First Rank, Fire!'])).toEqual({ '0:Order': ['First Rank, Fire!'] })
})
