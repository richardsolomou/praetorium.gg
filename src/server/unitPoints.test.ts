import { expect, it } from 'vitest'
import { bookOf, points } from './catalogue.fixtures'
import { priceOf } from '../shared/catalogueUnit'
import { mfmWargearOptionPoints } from '../shared/mfm'
import { vsRosterData } from '../shared/vsDataLegality'
import native from '../shared/vsNativeUnits.json' with { type: 'json' }

const loaded = bookOf({
  selectionEntries: [
    {
      id: 'lion',
      name: "Lion El'Jonson",
      type: 'model',
      costs: points(265),
      selectionEntries: [
        {
          id: 'relic',
          name: 'Relic',
          type: 'upgrade',
          costs: points(20),
          constraints: [{ id: 'relic-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
        },
      ],
    },
    { id: 'ally', name: 'Ally', type: 'model', costs: points(100) },
  ],
})
const single = (cost: number) => ({ faction: 'test', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: cost }] }], wargear: [] })
loaded.vsPoints = { books: {}, factions: {}, units: { lion: single(415), ally: single(100) }, detachments: {} }

it('prices a printed replacement instruction from its MFM wargear row', () => {
  const unit = { name: 'Desolation Squad', pricing: [], wargear: [{ item: 'Vengor Launcher', points: 5 }] }

  expect(mfmWargearOptionPoints(unit, 'The Sergeant can have their Superfrag Rocket Launcher replaced with 1 Vengor Launcher.', [])).toBe(5)
})

it('prices a printed optional equipment instruction from its MFM wargear row', () => {
  const unit = { name: 'Vehicle', pricing: [], wargear: [{ item: 'Multi-melta', points: 10 }] }

  expect(mfmWargearOptionPoints(unit, 'This model can be equipped with 1 Multi-melta.', [])).toBe(10)
})

it('prices the individual weapons in a compound option', () => {
  const unit = {
    name: 'Forgefiend',
    pricing: [],
    wargear: [{ item: 'Ectoplasma cannon', points: 5 }],
  }

  expect(mfmWargearOptionPoints(unit, '2 ectoplasma cannons', [{ name: 'Ectoplasma cannon', count: 4 }], 2)).toBe(10)
})

it('joins a singular MFM wargear name to its plural catalogue option', () => {
  const unit = { name: 'Talos', pricing: [], wargear: [{ item: 'Twin haywire blaster', points: 5 }] }

  expect(mfmWargearOptionPoints(unit, 'Twin Haywire Blasters', [])).toBe(5)
})

it('lists a datasheet the builder adds by VS Data at what its first pick costs, its printed wargear included', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const tank = 'astra-militarum.leman-russ-battle-tank'
  // The builder fields the tank by VS Data in the rules versions whose list names it.
  const rulesVersion = Object.entries(native).find(([, units]) => units.includes(tank))![0]
  const tankBook = {
    ...bookOf({ selectionEntries: [{ id: 'russ', name: 'Leman Russ Battle Tank', type: 'unit', costs: points(160) }] }),
    vsRoster: vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [
          {
            id: 'test',
            factions: [
              {
                id: 'astra-militarum',
                detachments: [],
                units: [
                  {
                    id: tank,
                    name: 'Leman Russ Battle Tank',
                    tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 160 }] }],
                    wargear: [{ item: `${tank}.lascannon`, points: 5 }],
                  },
                ],
              },
            ],
          },
        ],
        definitions: {
          faction: { 'astra-militarum': record('Astra Militarum', {}) },
          unit: { [tank]: record('Leman Russ Battle Tank', { faction: 'astra-militarum', keywords: ['VEHICLE'], sizes: [1] }) },
          model: {
            [`${tank}.tank`]: record('Leman Russ Battle Tank', { unit: tank, min: 1, max: 1, wargear: { [`${tank}.lascannon`]: 1 } }),
          },
          wargear: { [`${tank}.lascannon`]: record('Lascannon', {}) },
        },
      },
      { books: { cat: 'astra-militarum' }, detachments: {}, units: { russ: tank }, enhancements: {} },
      null,
      (id) => ({ russ: 'Leman Russ Battle Tank' })[id],
    ),
  }
  tankBook.vsRoster.rulesVersion = rulesVersion

  expect(priceOf(tankBook, 'cat', 'russ')).toBe(165)
})
