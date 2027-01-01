import { expect, it } from 'vitest'
import { bookOf, points } from './catalogue.fixtures'
import { priceOf } from '../shared/catalogueUnit'
import { vsRosterData } from '../shared/vsDataLegality'
import native from '../shared/vsNativeUnits.json' with { type: 'json' }
import { record } from '../core/vsRecord.fixtures'
import { VS_UPGRADE } from '../core/unitChoices'
import { vsDataUnitPoints } from '../shared/unitPoints'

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
const single = (cost: number) => ({ faction: 'test', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: cost }] }] })
loaded.vsPoints = { books: {}, factions: {}, units: { lion: single(415), ally: single(100) }, detachments: {} }

it('prices a detachment upgrade by its key in the field-manual fallback', () => {
  const choice = (key: string, name: string, cost: number) => ({
    key,
    name,
    chosen: key,
    optional: true,
    carried: false,
    room: 1,
    uniform: false,
    owner: null,
    options: [{ id: key, name, points: cost, count: 1, min: 0, max: 1 }],
  })
  const unit = { size: { models: 1 }, choices: [choice('weapon', 'Upgrade', 20), choice(VS_UPGRADE, 'Special training', 10)] }
  expect(vsDataUnitPoints({ ...loaded, vsRoster: undefined }, 'cat', 'lion', [], [], unit, 1)).toBe(425)
})

it('lists a datasheet the builder adds by VS Data at what its first pick costs, its printed wargear included', () => {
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
