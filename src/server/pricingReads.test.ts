import { describe, expect, it } from 'vitest'
import { calculateRosterAssessment, calculateRosterPrice, calculateRosterTotals } from '../shared/pricing'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { vsRosterData } from '../shared/vsDataLegality'
import { bookOf, onRoster, points, PTS, shelfOf } from './catalogue.fixtures'
import { gladiusList, gladiusTaskForce, intercessorSquad, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'
import type { LoadedRules } from '../shared/rules'
import type { PriceInput } from '../contracts/schemas'

// What pricing's callers read from a saved list: the library's total and fallback name (`calculateRosterTotals`) and the
// errors the builder shows (`calculateRosterPrice`).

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
    expect(calculateRosterTotals(list([{ entryId: 'ctan' }, { entryId: 'hexmark' }]), necrons(), null)?.label).toBe("HL 1K - C'tan")
  })

  it('keeps the name the list was saved under', () => {
    expect(calculateRosterTotals(list([{ entryId: 'ctan' }]), necrons(), null, 'Tomb world')).toEqual({ points: 330, label: 'Tomb world' })
  })

  it("totals a list of another book with the allies it takes, named by the list's own book", () => {
    const loaded = shelfOf(
      { name: 'Imperial Agents', selectionEntries: [{ id: 'inquisitor', name: 'Inquisitor', type: 'unit', costs: points(55) }] },
      {
        name: 'Grey Knights',
        selectionEntries: [{ id: 'brotherhood', name: 'Brotherhood Terminator Squad', type: 'unit', costs: points(185) }],
      },
    )
    const ally = { entryId: 'inquisitor', catalogueId: 'cat' }
    const input = { ...list([ally, { entryId: 'brotherhood' }, ally], []), catalogueId: 'cat-1' }

    expect(calculateRosterTotals(input, loaded, null)).toEqual({ points: 295, label: 'Grey Knights 1K - Brotherhood' })
    const price = calculateRosterPrice(input, loaded, null)
    expect(price?.points).toBe(295)
    // The builder says the allies were not checked, as the synced catalogue cannot say which an army may take.
    expect(price?.unhandled).toContain('allied-force eligibility is not present in the synced catalogue data')
  })

  it('totals a list of VS picks at the price the builder shows', () => {
    const loaded = vsOnlyCatalogue()
    const input = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null }
    const squad = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, input, intercessorSquad.entryId)! }
    const twoSquads = { ...input, units: [squad, squad] }

    expect(calculateRosterTotals(twoSquads, loaded, null)).toEqual({ points: 170, label: 'GTF 2K - Intercessor' })
    expect(calculateRosterPrice(twoSquads, loaded, null)?.points).toBe(170)
  })

  it('names a list without a Detachment by its faction', () => {
    expect(calculateRosterTotals(list([], []), necrons(), null)?.label).toBe('Test catalogue 1K')
  })

  it('names a list without a Detachment by its faction when the catalogue holds no tree', () => {
    const input = { ...gladiusList, detachmentIds: [], disposition: null, units: [] }
    expect(calculateRosterTotals(input, vsOnlyCatalogue(), null)?.label).toBe('Space Marines 2K')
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

describe('what a priced unit tells the builder and the battle', () => {
  const keyword = (unit: string, id: string, name: string) => ({ id: `${unit}-${id}`, targetId: id, name, primary: false })
  const book = () =>
    bookOf({
      categoryEntries: [
        { id: 'infantry', name: 'Infantry' },
        { id: 'vehicle', name: 'Vehicle' },
        { id: 'transport', name: 'Transport' },
      ],
      selectionEntries: [
        {
          id: 'boyz',
          name: 'Boyz',
          type: 'unit',
          categoryLinks: [keyword('boyz', 'infantry', 'Infantry')],
          selectionEntries: [
            {
              id: 'boy',
              name: 'Boy',
              type: 'model',
              costs: points(8),
              constraints: [
                { id: 'boy-min', type: 'min', value: 10, field: 'selections', scope: 'parent' },
                { id: 'boy-max', type: 'max', value: 20, field: 'selections', scope: 'parent' },
              ],
            },
          ],
        },
        {
          id: 'trukk',
          name: 'Trukk',
          type: 'unit',
          costs: points(65),
          categoryLinks: [keyword('trukk', 'vehicle', 'Vehicle'), keyword('trukk', 'transport', 'Transport')],
        },
      ],
    })

  // The builder offers a size only to a unit it can resize, and a battle lets only a transport carry units.
  it('lets a squad be resized and a transport carry units, and neither the other', () => {
    const units = calculateRosterPrice(list([{ entryId: 'boyz' }, { entryId: 'trukk' }], []), book(), null)?.units
    expect(units?.map(({ name, size, transport }) => ({ name, resizable: size.resizable, transport: transport ?? false }))).toEqual([
      { name: 'Boyz', resizable: true, transport: false },
      { name: 'Trukk', resizable: false, transport: true },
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

describe('a saved VS pick pricing builds by the catalogue instead', () => {
  // The Mob's VS Data takes an Axe in its Arms, which the catalogue's tree offers too.
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: { 'host.mob': record('Mob', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }) },
        model: { 'host.mob.mob': record('Mob', { unit: 'host.mob', min: 1, max: 1, wargear: {} }) },
        'roster-option': {
          'host.mob.arms': record('Arms', { unit: 'host.mob', choose: { min: 0, max: 1 }, choices: ['host.mob.axe'] }),
        },
        wargear: { 'host.mob.axe': record('Axe', {}) },
      },
    },
    { books: { cat: 'host' }, detachments: {}, units: { mob: 'host.mob' }, enhancements: {} },
    null,
    () => 'Mob',
  )
  const arms = {
    id: 'arms',
    name: 'Arms',
    constraints: [{ id: 'arms-max', type: 'max' as const, value: 1, field: 'selections', scope: 'parent' }],
    selectionEntries: [{ id: 'axe', name: 'Axe', type: 'upgrade' as const }],
  }
  const loaded = onRoster(
    shelfOf({
      selectionEntries: [{ id: 'mob', name: 'Mob', type: 'model', costs: points(50), selectionEntryGroups: [arms] }],
    }),
    vsRoster,
  )
  const listOf = (pick: PriceInput['units'][number]) => ({ ...list([pick], []), waivedRules: ['warlord' as const] })
  const reported = (pick: PriceInput['units'][number]) => {
    const price = calculateRosterPrice(listOf(pick), loaded, null)
    return [price?.builtAsSaved, price?.errors.flatMap((error) => ('unavailable' in error ? (error.unavailable ?? []) : []))]
  }

  it('reports one whose VS Data option is retired though its older catalogue choices still read, and resets it to its first VS pick', () => {
    const vs = { models: { 'host.mob.mob': 1 }, options: { 'host.mob.retired': { 'host.mob.axe': 1 } } }
    expect(reported({ entryId: 'mob', choices: { arms: 'axe' }, vs })).toEqual([
      false,
      [{ pickIndex: 0, entryId: 'mob', kind: 'vs', vs: vsFirstPickOf(loaded, listOf({ entryId: 'mob' }), 'mob') }],
    ])
  })
})

// A pick holding wargear the release retired, whose datasheet has no catalogue tree, comes back as its datasheet's first VS
// pick to reselect, keeping the Warlord and Enhancement the release still holds (`firstVsPickBuilt`).
describe('a VS pick rebuilt with no catalogue tree', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const lord = 'space-marines.test-lord'
  const crown = `${gladiusTaskForce.id}.crown`
  const loaded = vsOnlyCatalogue(
    vsOnlyLoaded({
      definitions: {
        unit: {
          [lord]: record('Lord', {
            faction: 'space-marines',
            coreAbilities: [],
            factionKeywords: ['ADEPTUS ASTARTES'],
            keywords: ['CHARACTER', 'INFANTRY', 'IMPERIUM'],
            sizes: [1],
          }),
        },
        model: { [`${lord}.lord`]: record('Lord', { unit: lord, min: 1, max: 1, keywords: ['CHARACTER'], wargear: {} }) },
        enhancement: {
          [crown]: record('Crown', {
            detachment: gladiusTaskForce.id,
            type: 'model',
            eligibility: { anyOf: [{ keywords: ['CHARACTER'] }] },
          }),
        },
      },
      factions: [
        {
          id: 'space-marines',
          detachments: [{ id: gladiusTaskForce.id, dp: 3, enhancements: [{ id: crown, points: 20 }] }],
          units: [{ id: lord, name: 'Lord', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 80 }] }] }],
        },
      ] as never,
    }),
  )

  it('keeps its Warlord and Enhancement while it asks to reselect its wargear', () => {
    const vs = {
      models: { [`${lord}.lord`]: 1 },
      options: { [`${lord}.retired`]: { [`${lord}.axe`]: 1 } },
      warlord: `${lord}.lord`,
      enhancement: crown,
    }
    const price = calculateRosterPrice(
      { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null, units: [{ entryId: `vs:${lord}`, vs }] },
      loaded,
      null,
    )!
    expect({
      warlord: price.units[0]?.toggles.filter((toggle) => toggle.name === 'Warlord').map((toggle) => toggle.selected),
      enhancements: price.units[0]?.enhancements,
      errors: price.errors.map((error) => error.message),
    }).toEqual({
      warlord: [true],
      enhancements: ['Crown'],
      errors: ['a saved choice is no longer available; reselect this unit’s options'],
    })
  })
})
