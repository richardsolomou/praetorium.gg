import { describe, expect, it } from 'vitest'
import { calculateRosterAssessment, calculateRosterPrice, calculateRosterTotals, unavailablePriceSelections } from '../shared/pricing'
import { bookOf, points, PTS } from './catalogue.fixtures'
import type { LoadedRules } from '../shared/rules'
import type { PriceInput } from '../contracts/schemas'

// What pricing's callers read from a saved list: the library's total and fallback name (`calculateRosterTotals`), the
// selections an import resets (`unavailablePriceSelections`), and the errors the builder shows (`calculateRosterPrice`).

const necrons = () =>
  bookOf({
    selectionEntries: [
      { id: 'ctan', name: "C'tan Shard of the Nightbringer", type: 'unit', costs: points(330) },
      {
        id: 'hexmark',
        name: 'Hexmark Destroyer',
        type: 'unit',
        costs: points(90),
        selectionEntries: [{ id: 'warlord', name: 'Warlord', type: 'upgrade' }],
      },
    ],
    sharedSelectionEntries: [
      {
        id: 'wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          {
            id: 'choices',
            name: 'Detachment',
            selectionEntries: [{ id: 'hypercrypt', name: 'Hypercrypt Legion', type: 'upgrade' }],
          },
        ],
      },
    ],
  })

const list = (units: PriceInput['units'], detachmentIds: string[] = ['hypercrypt']): PriceInput => ({
  catalogueId: 'cat',
  detachmentIds,
  disposition: null,
  limit: 1_000,
  units,
})

describe("a list's total and fallback name", () => {
  it('is nothing while the catalogue is not loaded', () => {
    expect(calculateRosterTotals(list([{ entryId: 'ctan' }]), null, null)).toBeNull()
  })

  it('totals the points the whole price totals', () => {
    const input = list([{ entryId: 'hexmark' }, { entryId: 'ctan' }])
    expect(calculateRosterTotals(input, necrons(), null)?.points).toBe(420)
    expect(calculateRosterPrice(input, necrons(), null)?.points).toBe(420)
  })

  it('charges a surcharge the datasheet asks of lists from its own book', () => {
    const book = bookOf({
      selectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          costs: points(75),
          modifiers: [
            {
              type: 'increment',
              field: PTS,
              value: 5,
              conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'primary-catalogue', childId: 'cat' }],
            },
          ],
        },
      ],
    })
    expect(calculateRosterTotals(list([{ entryId: 'captain' }], []), book, null)?.points).toBe(80)
  })

  it('names the priciest unit wherever it stands in the list', () => {
    expect(calculateRosterTotals(list([{ entryId: 'hexmark' }, { entryId: 'ctan' }]), necrons(), null)?.label).toBe("HL 1K - C'tan")
  })

  it('names the centrepiece and the Warlord as the whole price does', () => {
    const input = list([{ entryId: 'ctan' }, { entryId: 'hexmark', toggles: { warlord: 1 } }])
    expect(calculateRosterTotals(input, necrons(), null)?.label).toBe("HL 1K - C'tan & Hexmark")
    expect(calculateRosterPrice(input, necrons(), null)?.label).toBe("HL 1K - C'tan & Hexmark")
  })

  it('keeps a stored name over the one it would suggest', () => {
    expect(calculateRosterTotals(list([{ entryId: 'ctan' }]), necrons(), null, 'Night shift')?.label).toBe('Night shift')
  })

  it('names a list without a Detachment by its faction', () => {
    expect(calculateRosterTotals(list([], []), necrons(), null)?.label).toBe('Test catalogue 1K')
  })

  it('names the faction as the rules call it', () => {
    const rules = { factionNames: new Map([['test-catalogue', 'Sautekh Dynasty']]) } as Pick<LoadedRules, 'factionNames'>
    expect(calculateRosterTotals(list([], []), necrons(), rules)?.label).toBe('Sautekh Dynasty 1K')
  })

  it('names an empty list in a book the shelf no longer holds by its size alone', () => {
    expect(calculateRosterTotals({ ...list([], []), catalogueId: 'gone' }, necrons(), null)?.label).toBe('1K')
  })

  it('has no total while a saved datasheet is missing from the catalogue', () => {
    const input = list([{ entryId: 'ctan' }, { entryId: 'retired' }])
    expect(calculateRosterTotals(input, necrons(), null)).toBeNull()
  })
})

describe('the saved selections a list can no longer price', () => {
  it('is every saved datasheet while the catalogue is not loaded', () => {
    expect(unavailablePriceSelections(list([{ entryId: 'ctan' }, { entryId: 'hexmark' }]), null)).toEqual([
      { pickIndex: 0, entryId: 'ctan', kind: 'datasheet' },
      { pickIndex: 1, entryId: 'hexmark', kind: 'datasheet' },
    ])
  })

  it('is only what the loaded catalogue no longer offers', () => {
    const input = list([{ entryId: 'ctan' }, { entryId: 'retired' }, { entryId: 'hexmark', toggles: { invented: 1 } }])
    expect(unavailablePriceSelections(input, necrons())).toEqual([
      { pickIndex: 1, entryId: 'retired', kind: 'datasheet' },
      { pickIndex: 2, entryId: 'hexmark', kind: 'toggle', key: 'invented' },
    ])
  })
})

describe('a list priced without its catalogue', () => {
  it('has no price and no assessment', () => {
    expect(calculateRosterPrice(list([{ entryId: 'ctan' }]), null, null)).toBeNull()
    expect(calculateRosterAssessment(list([{ entryId: 'ctan' }]), null, null)).toBeNull()
  })
})

describe('the saved choices a priced list says to reset', () => {
  it('names each datasheet with only its own lost choices', () => {
    const input = list([
      { entryId: 'ctan', toggles: { gaze: 1 } },
      { entryId: 'hexmark', toggles: { warlord: 1, relic: 1 } },
    ])
    expect(calculateRosterPrice(input, necrons(), null)?.errors).toEqual([
      {
        entryId: 'ctan',
        entryName: "C'tan Shard of the Nightbringer",
        message: 'a saved choice is no longer available; reselect this unit’s options',
        unavailable: [{ pickIndex: 0, entryId: 'ctan', kind: 'toggle', key: 'gaze' }],
      },
      {
        entryId: 'hexmark',
        entryName: 'Hexmark Destroyer',
        message: 'a saved choice is no longer available; reselect this unit’s options',
        unavailable: [{ pickIndex: 1, entryId: 'hexmark', kind: 'toggle', key: 'relic' }],
      },
    ])
  })
})

describe('the Warlord a priced list is asked for', () => {
  const book = () =>
    bookOf({
      selectionEntries: [
        { id: 'squad', name: 'Squad', type: 'unit', costs: points(80) },
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          costs: points(80),
          selectionEntries: [{ id: 'warlord', name: 'Warlord', type: 'upgrade' }],
        },
      ],
    })

  it('is asked of the army as a whole once a unit could be one', () => {
    expect(calculateRosterPrice(list([{ entryId: 'squad' }, { entryId: 'captain' }], []), book(), null)?.errors).toEqual([
      { entryId: 'warlord', entryName: 'Army', message: 'needs a Warlord' },
    ])
  })
})

describe('saved counts a priced list says no longer fit', () => {
  const book = () =>
    bookOf({
      selectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'troopers',
              name: 'Troopers',
              defaultSelectionEntryId: 'trooper',
              constraints: [
                { id: 'troopers-min', type: 'min', value: 4, field: 'selections', scope: 'parent' },
                { id: 'troopers-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
              ],
              selectionEntries: [
                { id: 'trooper', name: 'Trooper', type: 'model', costs: points(10) },
                { id: 'veteran', name: 'Veteran', type: 'model', costs: points(10) },
              ],
            },
          ],
        },
      ],
    })

  it('names only the count the unit cannot hold, beside one a larger squad still holds', () => {
    const input = list([{ entryId: 'squad', models: 5, spreads: { troopers: { trooper: 12, veteran: 7 } } }], [])
    expect(calculateRosterPrice(input, book(), null)?.errors.map((error) => error.message)).toEqual([
      'the saved 12× Trooper is no longer available; it now has 0',
    ])
  })
})
