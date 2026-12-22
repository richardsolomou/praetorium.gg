import { expect, it } from 'vitest'
import { bookOf, points } from './catalogue.fixtures'
import { priceOf } from '../shared/catalogueUnit'
import { calculateRosterAssessment, calculateRosterPrice, calculateRosterTotals, savedRosterPriceInput } from '../shared/pricing'
import { mfmWargearOptionPoints } from '../shared/mfm'
import { vsRosterData } from '../shared/vsDataLegality'
import { type VsPointsIndex } from '../shared/vsDataPoints'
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
/** VS Data's prices for one datasheet, as a rules version without VS Data's definitions reads them (`vsMfmUnit`). */
const vsPriced = (
  entryId: string,
  tiers: NonNullable<VsPointsIndex['units'][string]>['tiers'],
  wargear: NonNullable<VsPointsIndex['units'][string]>['wargear'] = [],
): VsPointsIndex => ({ books: {}, factions: {}, units: { [entryId]: { faction: 'test', tiers, wargear } }, detachments: {} })
const single = (cost: number) => ({ faction: 'test', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: cost }] }], wargear: [] })
loaded.vsPoints = { books: {}, factions: {}, units: { lion: single(415), ally: single(100) }, detachments: {} }

const input = {
  catalogueId: 'cat',
  detachmentIds: [],
  disposition: null,
  limit: 2_000,
  units: [{ entryId: 'lion' }, { entryId: 'ally' }],
}

it('uses VS Data’s price in the picker, roster, assessment, and total', () => {
  const priced = calculateRosterPrice(input, loaded, null)
  const assessed = calculateRosterAssessment(input, loaded, null)
  const total = calculateRosterTotals(input, loaded, null)

  expect({
    picker: priceOf(loaded, 'cat', 'lion'),
    unit: priced?.units[0]?.points,
    roster: priced?.points,
    assessment: assessed?.points,
    total: total?.points,
  }).toEqual({
    picker: 415,
    unit: 415,
    roster: 515,
    assessment: 515,
    total: 515,
  })
})

it.each([3, 4, 5, 6])('prices saved %i-model squads from VS Data across copy tiers and roster summaries', (models) => {
  const catalogue = bookOf({
    selectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        costs: points(95),
        selectionEntries: [
          {
            id: 'body',
            name: 'Body',
            type: 'model',
            constraints: [
              { id: 'min', type: 'min', value: 3, field: 'selections', scope: 'parent' },
              { id: 'max', type: 'max', value: 6, field: 'selections', scope: 'parent' },
            ],
          },
        ],
      },
    ],
  })
  catalogue.vsPoints = vsPriced('squad', [
    {
      copies: { from: 1, to: 2 },
      costs: [
        { models: 3, points: 100 },
        { models: 6, points: 215 },
      ],
    },
    {
      copies: { from: 3 },
      costs: [
        { models: 3, points: 130 },
        { models: 6, points: 245 },
      ],
    },
  ])
  const saved = savedRosterPriceInput({
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 2_000,
    picks: Array.from({ length: 3 }, () => ({ entryId: 'squad', models })),
  })
  expect({
    units: calculateRosterPrice(saved, catalogue, null)?.units.map((unit) => unit.points),
    assessment: calculateRosterAssessment(saved, catalogue, null)?.points,
    total: calculateRosterTotals(saved, catalogue, null)?.points,
  }).toEqual(
    models === 3 ? { units: [100, 100, 130], assessment: 330, total: 330 } : { units: [215, 215, 245], assessment: 675, total: 675 },
  )
})

it('uses VS Data wargear prices after a selected option is saved and reloaded', () => {
  const catalogue = bookOf({
    selectionEntries: [
      {
        id: 'tank',
        name: 'Tank',
        type: 'model',
        costs: points(100),
        selectionEntryGroups: [
          {
            id: 'pintle',
            name: 'Pintle mount',
            constraints: [{ id: 'pintle-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
            selectionEntries: [{ id: 'melta', name: 'Multi-melta', type: 'upgrade' }],
          },
        ],
      },
    ],
  })
  catalogue.vsPoints = vsPriced(
    'tank',
    [{ copies: { from: 1 }, costs: [{ models: 1, points: 95 }] }],
    [{ item: 'Multi-melta', points: 10 }],
  )
  const saved = JSON.parse(
    JSON.stringify({
      catalogueId: 'cat',
      detachmentIds: [],
      disposition: null,
      limit: 2_000,
      picks: [{ entryId: 'tank', choices: { pintle: 'melta' } }],
    }),
  )
  const savedInput = savedRosterPriceInput(saved)
  const priced = calculateRosterPrice(savedInput, catalogue, null)

  expect({
    picker: priceOf(catalogue, 'cat', 'tank'),
    option: priced?.units[0]?.choices.find((choice) => choice.key === 'pintle')?.options[0]?.points,
    unit: priced?.units[0]?.points,
    roster: priced?.points,
    assessment: calculateRosterAssessment(savedInput, catalogue, null)?.points,
    total: calculateRosterTotals(savedInput, catalogue, null)?.points,
  }).toEqual({ picker: 95, option: 10, unit: 105, roster: 105, assessment: 105, total: 105 })
})

it('charges VS Data once for an option whose catalogue cost sits on its weapons', () => {
  const catalogue = bookOf({
    selectionEntries: [
      {
        id: 'tank',
        name: 'Tank',
        type: 'model',
        costs: points(100),
        selectionEntryGroups: [
          {
            id: 'sponsons',
            name: 'Sponsons',
            constraints: [{ id: 'sponsons-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
            selectionEntries: [
              {
                id: 'meltas',
                name: '2 Multi-meltas',
                type: 'upgrade',
                selectionEntries: [
                  {
                    id: 'melta',
                    name: 'Multi-melta',
                    type: 'upgrade',
                    costs: points(5),
                    constraints: [
                      { id: 'melta-min', type: 'min', value: 2, field: 'selections', scope: 'parent' },
                      { id: 'melta-max', type: 'max', value: 2, field: 'selections', scope: 'parent' },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  catalogue.vsPoints = vsPriced('tank', [{ copies: { from: 1 }, costs: [{ models: 1, points: 95 }] }], [{ item: 'Multi-melta', points: 5 }])
  const roster = {
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 2_000,
    units: [{ entryId: 'tank', choices: { sponsons: 'meltas' } }],
  }

  expect(calculateRosterPrice(roster, catalogue, null)?.units[0]?.points).toBe(105)
})

it('prices an option taken by several identical models per model', () => {
  const catalogue = bookOf({
    selectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        costs: points(100),
        selectionEntries: [
          {
            id: 'trooper',
            name: 'Trooper',
            type: 'model',
            constraints: [
              { id: 'trooper-min', type: 'min', value: 4, field: 'selections', scope: 'parent' },
              { id: 'trooper-max', type: 'max', value: 4, field: 'selections', scope: 'parent' },
            ],
            selectionEntryGroups: [
              {
                id: 'weapons',
                name: 'Weapons',
                defaultSelectionEntryId: 'bolter',
                constraints: [
                  { id: 'weapons-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                  { id: 'weapons-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                ],
                selectionEntries: [
                  { id: 'bolter', name: 'Storm bolter', type: 'upgrade' },
                  {
                    id: 'hammer',
                    name: 'Thunder hammer and storm shield',
                    type: 'upgrade',
                    selectionEntries: [
                      {
                        id: 'hammer-weapon',
                        name: 'Thunder hammer',
                        type: 'upgrade',
                        constraints: [{ id: 'hammer-min', type: 'min', value: 1, field: 'selections', scope: 'parent' }],
                      },
                      {
                        id: 'shield',
                        name: 'Storm shield',
                        type: 'upgrade',
                        costs: points(5),
                        constraints: [{ id: 'shield-min', type: 'min', value: 1, field: 'selections', scope: 'parent' }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  catalogue.vsPoints = vsPriced(
    'squad',
    [{ copies: { from: 1 }, costs: [{ models: 4, points: 100 }] }],
    [{ item: 'Storm shield', points: 5 }],
  )
  const roster = {
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 2_000,
    units: [{ entryId: 'squad', choices: { 'trooper/weapons': 'hammer' } }],
  }

  expect(
    calculateRosterPrice(roster, catalogue, null)?.units[0]?.choices[0]?.options.find((option) => option.id === 'hammer')?.points,
  ).toBe(5)
})

it('leaves a weapon chosen inside a model option to that choice', () => {
  const catalogue = bookOf({
    selectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        costs: points(100),
        selectionEntryGroups: [
          {
            id: 'terminators',
            name: 'Terminators',
            defaultSelectionEntryId: 'terminator',
            constraints: [
              { id: 'terminators-min', type: 'min', value: 5, field: 'selections', scope: 'parent' },
              { id: 'terminators-max', type: 'max', value: 5, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              { id: 'terminator', name: 'Terminator', type: 'model' },
              {
                id: 'gunner',
                name: 'Terminator w/ Heavy Weapon',
                type: 'model',
                constraints: [{ id: 'gunner-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
                selectionEntryGroups: [
                  {
                    id: 'heavy',
                    name: 'Heavy Weapon',
                    defaultSelectionEntryId: 'cannon',
                    constraints: [
                      { id: 'heavy-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                      { id: 'heavy-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                    ],
                    selectionEntries: [
                      { id: 'cannon', name: 'Assault cannon', type: 'upgrade' },
                      { id: 'cyclone', name: 'Cyclone missile launcher', type: 'upgrade', costs: points(10) },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  catalogue.vsPoints = vsPriced(
    'squad',
    [{ copies: { from: 1 }, costs: [{ models: 5, points: 100 }] }],
    [{ item: 'Cyclone missile launcher', points: 10 }],
  )
  const roster = {
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 2_000,
    units: [{ entryId: 'squad', choices: { 'terminators/gunner/heavy': 'cyclone' } }],
  }

  expect(calculateRosterPrice(roster, catalogue, null)?.units[0]?.points).toBe(110)
})

it('charges VS Data only for the copy of required wargear the unit does not carry free', () => {
  const catalogue = bookOf({
    selectionEntries: [
      {
        id: 'tank',
        name: 'Tank',
        type: 'model',
        costs: points(100),
        selectionEntryGroups: [
          {
            id: 'pintle',
            name: 'Pintle Mount Option',
            constraints: [{ id: 'pintle-max', type: 'max', value: 3, field: 'selections', scope: 'parent' }],
            selectionEntries: [
              {
                id: 'melta',
                name: 'Multi-melta',
                type: 'upgrade',
                constraints: [
                  { id: 'melta-min', type: 'min', value: 2, field: 'selections', scope: 'parent' },
                  { id: 'melta-max', type: 'max', value: 3, field: 'selections', scope: 'parent' },
                ],
              },
              {
                id: 'stubber',
                name: 'Ironhail Heavy Stubber',
                type: 'upgrade',
                constraints: [{ id: 'stubber-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
    ],
  })
  catalogue.vsPoints = vsPriced(
    'tank',
    [{ copies: { from: 1 }, costs: [{ models: 1, points: 95 }] }],
    [{ item: 'Multi-melta', points: 10, free: 2 }],
  )
  const saved = JSON.parse(
    JSON.stringify({
      catalogueId: 'cat',
      detachmentIds: [],
      disposition: null,
      limit: 2_000,
      picks: [{ entryId: 'tank', spreads: { pintle: { melta: 3 } } }],
      waivedRules: ['warlord'],
    }),
  )
  const priced = calculateRosterPrice(savedRosterPriceInput(saved), catalogue, null)

  expect({ picker: priceOf(catalogue, 'cat', 'tank'), unit: priced?.units[0]?.points, errors: priced?.errors }).toEqual({
    picker: 95,
    unit: 105,
    errors: [],
  })
})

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

it('prices a datasheet whose models are all optional from the unit it lists', () => {
  const catalogue = bookOf({
    selectionEntries: [
      {
        id: 'battery',
        name: 'Sentry Battery',
        type: 'unit',
        selectionEntries: [
          {
            id: 'turret',
            name: 'Sentry Turret',
            type: 'model',
            costs: points(30),
            constraints: [{ id: 'turret-max', type: 'max', value: 3, field: 'selections', scope: 'parent' }],
          },
        ],
      },
    ],
  })
  catalogue.vsPoints = vsPriced('battery', [{ copies: { from: 1 }, costs: [{ models: 1, points: 30 }] }])

  expect(priceOf(catalogue, 'cat', 'battery')).toBe(30)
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
