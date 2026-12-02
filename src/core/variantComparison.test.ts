import { describe, expect, it } from 'vitest'
import { type ComparedPick, type ComparedUnit, compareCell, comparisonRows, sameCell } from './variantComparison'

const unit = (fields: Partial<ComparedUnit> = {}): ComparedUnit => ({
  models: 10,
  points: 100,
  wargear: [],
  warlord: false,
  enhancement: null,
  upgrades: [],
  joins: null,
  rides: null,
  place: { position: 0, attachedTo: null, attaches: null },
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
    expect(compareCell([tesla], [gauss])).toEqual({
      removed: [],
      units: [
        {
          unit: tesla,
          mark: 'changed',
          from: gauss,
          change: {
            models: { from: 10, to: 5 },
            gained: [{ name: 'Tesla carbine', count: 2 }],
            lost: [{ name: 'Gauss blaster', count: 7 }],
            warlord: null,
            enhancement: null,
            upgrades: { gained: [], lost: [] },
            joins: null,
            rides: null,
          },
        },
      ],
    })
  })

  it('names a unit made Warlord, given an Enhancement or an Upgrade, or moved to another bodyguard', () => {
    const before = unit({ joins: 'Immortals' })
    const after = unit({ warlord: true, enhancement: 'Veil of Darkness', upgrades: ['Adrenal Glands'], joins: 'Necron Warriors' })
    expect(compareCell([after], [before]).units[0]).toMatchObject({
      mark: 'changed',
      change: {
        warlord: { from: false, to: true },
        enhancement: { from: null, to: 'Veil of Darkness' },
        upgrades: { gained: ['Adrenal Glands'], lost: [] },
        joins: { from: 'Immortals', to: 'Necron Warriors' },
      },
    })
  })

  it('pairs each resized squad with the one carrying its own weapons rather than one of the same size', () => {
    const squad = (models: number, weapon: string) => unit({ models, wargear: [{ name: weapon, count: models }] })
    const { units } = compareCell(
      [squad(10, 'Gauss blaster'), squad(5, 'Tesla carbine')],
      [squad(5, 'Gauss blaster'), squad(10, 'Tesla carbine')],
    )
    expect(units.map((marked) => marked.mark === 'changed' && [marked.change.models, marked.change.gained, marked.change.lost])).toEqual([
      [{ from: 5, to: 10 }, [{ name: 'Gauss blaster', count: 5 }], []],
      [{ from: 10, to: 5 }, [], [{ name: 'Tesla carbine', count: 5 }]],
    ])
  })

  it('marks an extra copy as added and leaves the matching unit the same', () => {
    const extra = unit({ wargear: [{ name: 'Gauss blaster', count: 10 }] })
    expect(compareCell([gauss, extra], [gauss]).units.map((marked) => marked.mark)).toEqual(['same', 'added'])
  })

  it('keeps a unit only the comparison list has as removed, rather than marking the other list', () => {
    expect(compareCell([], [gauss])).toEqual({ units: [], removed: [gauss] })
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
    expect(sameCell(compareCell(row!.cells[0]!, row!.cells[1]!))).toBe(true)
  })
})
