import { describe, expect, it } from 'vitest'
import { calculateRosterAssessment, calculateRosterPrice, calculateRosterTotals } from '../shared/pricing'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { vsRosterData } from '../shared/vsDataLegality'
import { bookOf, onRoster, points, shelfOf } from './catalogue.fixtures'
import { gladiusList, gladiusTaskForce, intercessorSquad, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'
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

  it('totals a list of VS picks at the price the builder shows', () => {
    const loaded = vsOnlyCatalogue()
    const input = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null }
    const squad = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, input, intercessorSquad.entryId)! }
    const twoSquads = { ...input, units: [squad, squad] }

    expect(calculateRosterTotals(twoSquads, loaded, null)).toEqual({ points: 170, label: 'GTF 2K - Intercessor' })
    expect(calculateRosterPrice(twoSquads, loaded, null)?.points).toBe(170)
  })

  it('names a list without a Detachment by its faction when the catalogue holds no tree', () => {
    const input = { ...gladiusList, detachmentIds: [], disposition: null, units: [] }
    expect(calculateRosterTotals(input, vsOnlyCatalogue(), null)?.label).toBe('Space Marines 2K')
  })

  it('names an empty list in a book the shelf no longer holds by its size alone', () => {
    expect(calculateRosterTotals({ ...list([], []), catalogueId: 'gone' }, necrons(), null)?.label).toBe('1K')
  })

  it('has no total while a saved datasheet is missing from the catalogue', () => {
    const input = list([{ entryId: 'ctan' }, { entryId: 'retired' }])
    expect(calculateRosterTotals(input, necrons(), null)).toBeNull()
  })
})

describe('a list priced without its catalogue', () => {
  it('has no price and no assessment', () => {
    expect(calculateRosterPrice(list([{ entryId: 'ctan' }]), null, null)).toBeNull()
    expect(calculateRosterAssessment(list([{ entryId: 'ctan' }]), null, null)).toBeNull()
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
