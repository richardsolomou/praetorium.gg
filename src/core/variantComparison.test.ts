import { describe, expect, it } from 'vitest'
import { type ComparedPick, type ComparedUnit, cellDifference, comparisonRows, rowDiffers } from './variantComparison'

const unit = (fields: Partial<ComparedUnit> = {}): ComparedUnit => ({
  models: 10,
  points: 100,
  wargear: [],
  warlord: false,
  enhancement: null,
  joins: null,
  rides: null,
  ...fields,
})
const pick = (datasheet: string, name: string, group: ComparedPick['group'], wargear: ComparedUnit['wargear'] = []): ComparedPick => ({
  ...unit({ wargear }),
  datasheet,
  name,
  group,
})
const gauss = unit({ wargear: [{ name: 'Gauss blaster', count: 10 }] })

describe('comparing a datasheet across a variant group', () => {
  it('names the wargear and model count a changed loadout trades', () => {
    const tesla = unit({
      models: 5,
      wargear: [
        { name: 'Gauss blaster', count: 3 },
        { name: 'Tesla carbine', count: 2 },
      ],
    })
    expect(cellDifference([tesla], [gauss])).toEqual({
      more: 0,
      fewer: 0,
      loadouts: [
        {
          models: { from: 10, to: 5 },
          gained: [{ name: 'Tesla carbine', count: 2 }],
          lost: [{ name: 'Gauss blaster', count: 7 }],
          warlord: null,
          enhancement: null,
          joins: null,
          rides: null,
        },
      ],
    })
  })

  it('names a unit made Warlord, given an Enhancement or moved to another bodyguard', () => {
    const before = unit({ joins: 'Immortals' })
    const after = unit({ warlord: true, enhancement: 'Veil of Darkness', joins: 'Necron Warriors' })
    expect(cellDifference([after], [before]).loadouts[0]).toMatchObject({
      warlord: { from: false, to: true },
      enhancement: { from: null, to: 'Veil of Darkness' },
      joins: { from: 'Immortals', to: 'Necron Warriors' },
    })
  })

  it('counts an extra copy as one more unit and leaves the matching unit unchanged', () => {
    expect(cellDifference([gauss, gauss], [gauss])).toEqual({ more: 1, fewer: 0, loadouts: [] })
  })

  it('says the reference list has the unit another list lacks, rather than the other way round', () => {
    expect(cellDifference([], [gauss])).toEqual({ more: 0, fewer: 1, loadouts: [] })
  })
})

describe('the rows of a variant group', () => {
  it('shelves datasheets by unit group, then by name, with each list in its own column', () => {
    const rows = comparisonRows([
      [pick('warriors', 'Necron Warriors', 'battleline'), pick('overlord', 'Overlord', 'character')],
      [pick('immortals', 'Immortals', 'infantry'), pick('overlord', 'Overlord', 'character')],
    ])
    expect(rows.map((row) => [row.name, row.cells.map((cell) => cell.length)])).toEqual([
      ['Overlord', [1, 1]],
      ['Necron Warriors', [1, 0]],
      ['Immortals', [0, 1]],
    ])
  })

  it('finds a datasheet every list fields alike the same, whatever order the lists hold its units in or their wargear', () => {
    const tesla = pick('immortals', 'Immortals', 'infantry', [
      { name: 'Tesla carbine', count: 4 },
      { name: 'Gauss blaster', count: 1 },
    ])
    const teslaListedOtherwise = pick('immortals', 'Immortals', 'infantry', [
      { name: 'Gauss blaster', count: 1 },
      { name: 'Tesla carbine', count: 4 },
    ])
    const gaussPick = pick('immortals', 'Immortals', 'infantry', [{ name: 'Gauss blaster', count: 5 }])
    const [row] = comparisonRows([
      [tesla, gaussPick],
      [gaussPick, teslaListedOtherwise],
    ])
    expect(rowDiffers(row!)).toBe(false)
  })
})
