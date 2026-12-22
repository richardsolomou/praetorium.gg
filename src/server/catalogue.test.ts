import { describe, expect, it } from 'vitest'
import { woundsOf } from '../shared/catalogue'
import { unitBattleDetailsIn } from '../shared/unitBattleDetails'
import { categories, shelfOf } from './catalogue.fixtures'

describe('a datasheet', () => {
  it('reads battle details for a library unit through the army that fields it', () => {
    const book = shelfOf(
      {
        name: 'Library',
        library: true,
        selectionEntries: [{ id: 'gun', name: 'Sentry Gun', type: 'unit', categoryLinks: categories('Vehicle') }],
      },
      { name: 'Army', catalogueLinks: [{ targetId: 'cat', importRootEntries: true }] },
    )

    expect(unitBattleDetailsIn(book, 'cat-1', ['gun'])).toEqual([{ entryId: 'gun' }])
  })
})

describe('the wounds one model of a datasheet takes', () => {
  const profile = (type: string, ...wounds: string[]) => ({
    type,
    values: wounds.map((value) => ({ name: 'W', value })),
  })

  it('is read off the unit profile', () => {
    expect(woundsOf([profile('Unit', '12')])).toBe(12)
  })

  it('is read whatever case the book writes the profile type in', () => {
    expect(woundsOf([{ type: 'unit', values: [{ name: 'Wounds', value: '4' }] }])).toBe(4)
  })

  it('is read whatever the book pads the characteristic name with', () => {
    expect(woundsOf([{ type: 'Unit', values: [{ name: ' W ', value: '3' }] }])).toBe(3)
  })

  it('leaves out a profile that gives its model no wounds', () => {
    expect(woundsOf([profile('Unit', '3'), profile('Unit', '0'), profile('Unit', '-')])).toBe(3)
  })

  it('is the shared number when several kinds of model agree on it', () => {
    expect(woundsOf([profile('Unit', '3'), profile('Unit', '3')])).toBe(3)
  })

  it('is unknown when the kinds of model disagree', () => {
    // A sergeant standing with his veterans. A unit is one row here, so naming either
    // number would be wrong for the rest of the squad.
    expect(woundsOf([profile('Unit', '4'), profile('Unit', '3')])).toBeNull()
  })

  it('is unknown when nothing states it', () => {
    expect(woundsOf([{ type: 'Unit', values: [{ name: 'T', value: '5' }] }])).toBeNull()
  })

  it('ignores a weapon profile that happens to carry the same letter', () => {
    expect(woundsOf([profile('Ranged Weapons', '2'), profile('Unit', '6')])).toBe(6)
  })
})
