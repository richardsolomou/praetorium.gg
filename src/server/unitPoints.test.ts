import { describe, expect, it } from 'vitest'
import { evaluate } from '../core/evaluate'
import { buildUnit } from '../core/roster'
import { bookOf, card, points, withCards } from './catalogue.fixtures'
import { priceOf, rosterPrices } from '../shared/catalogueUnit'
import { calculateRosterAssessment, calculateRosterPrice, calculateRosterTotals, savedRosterPriceInput } from '../shared/pricing'
import { unitPointAdjustment, vsDataUnitPoints } from '../shared/unitPoints'
import { mfmWargearOptionPoints } from '../shared/mfm'
import { vsRosterData } from '../shared/vsDataLegality'
import { vsMfmDetachment, vsPointsIndex } from '../shared/vsDataPoints'
import { vsDataDefinitions } from '../core/vsDataConstruction'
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
loaded.factionContents.set(
  'test-catalogue',
  withCards(
    'Test catalogue',
    new Map([
      ["Lion El'Jonson", card({ points: [{ models: '1', cost: '415', keyword: null, faction: null, detachment: null }] })],
      ['Ally', card({ points: [{ models: '1', cost: '100', keyword: null, faction: null, detachment: null }] })],
    ]),
  ),
)
const input = {
  catalogueId: 'cat',
  detachmentIds: [],
  disposition: null,
  limit: 2_000,
  units: [{ entryId: 'lion' }, { entryId: 'ally' }],
}

it('uses the current card row in the picker, roster, assessment, and total', () => {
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

it('keeps the catalogue price when the card row is conditional', () => {
  const conditional = bookOf({ selectionEntries: [{ id: 'lion', name: "Lion El'Jonson", type: 'model', costs: points(265) }] })
  conditional.factionContents.set(
    'test-catalogue',
    withCards(
      'Test catalogue',
      new Map([["Lion El'Jonson", card({ points: [{ models: '1', cost: '415', keyword: 'Primarch', faction: null, detachment: null }] })]]),
    ),
  )

  expect(unitPointAdjustment(conditional, 'cat', 'cat', 'lion', 1)).toBe(0)
})

it('keeps the catalogue price when the card prints two prices for one model count', () => {
  const ambiguous = bookOf({ selectionEntries: [{ id: 'lion', name: "Lion El'Jonson", type: 'model', costs: points(265) }] })
  ambiguous.factionContents.set(
    'test-catalogue',
    withCards(
      'Test catalogue',
      new Map([
        [
          "Lion El'Jonson",
          card({
            points: [
              { models: '1', cost: '265', keyword: null, faction: null, detachment: null },
              { models: '1', cost: '415', keyword: null, faction: null, detachment: null },
            ],
          }),
        ],
      ]),
    ),
  )

  expect(unitPointAdjustment(ambiguous, 'cat', 'cat', 'lion', 1)).toBe(0)
})

it('retains the price of selected catalogue upgrades above the card price', () => {
  const priced = calculateRosterPrice({ ...input, units: [{ entryId: 'lion', choices: { relic: 'relic' } }] }, loaded, null)

  expect({ unit: priced?.units[0]?.points, roster: priced?.points }).toEqual({ unit: 435, roster: 435 })
})

it('prices first, second, and third copies from MFM without retaining BSData copy surcharges', () => {
  const catalogue = bookOf({
    selectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'model',
        costs: points(100),
        modifiers: [
          {
            field: 'cost-pts',
            type: 'increment',
            value: 10,
            conditionGroups: [
              {
                type: 'and',
                localConditionGroups: [
                  {
                    field: 'selections',
                    includeChildForces: true,
                    includeChildSelections: true,
                    repeats: 1,
                    scope: 'parent',
                    type: 'atLeast',
                    value: 2,
                    conditions: [
                      { childId: 'any', field: 'selections', scope: 'self', shared: true, type: 'before', value: 1 },
                      { childId: 'squad', field: 'selections', scope: 'self', shared: true, type: 'instanceOf', value: 1 },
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
  catalogue.factionContents.set(
    'test-catalogue',
    withCards(
      'Test catalogue',
      new Map([['Squad', card({ points: [{ models: '1', cost: '100', keyword: null, faction: null, detachment: null }] })]]),
    ),
  )
  catalogue.mfm = new Map([
    [
      'test-catalogue',
      {
        slug: 'test-catalogue',
        version: '1.5',
        units: [
          {
            name: 'Squad',
            pricing: [
              { range: '[1,2]', costs: [{ models: 1, points: 90 }] },
              { range: '[3,)', costs: [{ models: 1, points: 105 }] },
            ],
          },
        ],
      },
    ],
  ])
  const saved = {
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 2_000,
    picks: [{ entryId: 'squad' }, { entryId: 'squad' }, { entryId: 'squad' }],
  }
  const baseline = buildUnit('squad', catalogue.index)!.selection
  expect(evaluate([baseline, baseline, baseline], catalogue.index).selectionPoints[0]).toEqual([100, 100, 110])
  const pricedInput = savedRosterPriceInput(saved)
  expect({
    picker: priceOf(catalogue, 'cat', 'squad'),
    pickerLaterCopies: rosterPrices(catalogue, 'cat', 'squad', []).laterCopyPoints,
    units: calculateRosterPrice(pricedInput, catalogue, null)?.units.map((unit) => unit.points),
    assessment: calculateRosterAssessment(pricedInput, catalogue, null)?.points,
    total: calculateRosterTotals(pricedInput, catalogue, null)?.points,
  }).toEqual({ picker: 90, pickerLaterCopies: [90, 105, 105, 105, 105], units: [90, 90, 105], assessment: 285, total: 285 })
})

it.each([3, 4, 5, 6])('prices saved %i-model squads from MFM across copy tiers and roster summaries', (models) => {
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
  catalogue.mfm = new Map([
    [
      'test-catalogue',
      {
        slug: 'test-catalogue',
        version: '1.5',
        units: [
          {
            name: 'Squad',
            pricing: [
              {
                range: '[1,2]',
                costs: [
                  { models: 3, points: 100 },
                  { models: 6, points: 215 },
                ],
              },
              {
                range: '[3,)',
                costs: [
                  { models: 3, points: 130 },
                  { models: 6, points: 245 },
                ],
              },
            ],
          },
        ],
      },
    ],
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

it('uses MFM wargear prices after a selected option is saved and reloaded', () => {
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
  catalogue.mfm = new Map([
    [
      'test-catalogue',
      {
        slug: 'test-catalogue',
        version: '1.5',
        units: [
          {
            name: 'Tank',
            pricing: [{ range: '[1,)', costs: [{ models: 1, points: 95 }] }],
            wargear: [{ item: 'Multi-melta', points: 10 }],
          },
        ],
      },
    ],
  ])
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

it('charges MFM once for an option whose catalogue cost sits on its weapons', () => {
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
  catalogue.mfm = new Map([
    [
      'test-catalogue',
      {
        slug: 'test-catalogue',
        version: '1.5',
        units: [
          {
            name: 'Tank',
            pricing: [{ range: '[1,)', costs: [{ models: 1, points: 95 }] }],
            wargear: [{ item: 'Multi-melta', points: 5 }],
          },
        ],
      },
    ],
  ])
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
  catalogue.mfm = new Map([
    [
      'test-catalogue',
      {
        slug: 'test-catalogue',
        version: '1.5',
        units: [
          {
            name: 'Squad',
            pricing: [{ range: '[1,)', costs: [{ models: 4, points: 100 }] }],
            wargear: [{ item: 'Storm shield', points: 5 }],
          },
        ],
      },
    ],
  ])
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
  catalogue.mfm = new Map([
    [
      'test-catalogue',
      {
        slug: 'test-catalogue',
        version: '1.5',
        units: [
          {
            name: 'Squad',
            pricing: [{ range: '[1,)', costs: [{ models: 5, points: 100 }] }],
            wargear: [{ item: 'Cyclone missile launcher', points: 10 }],
          },
        ],
      },
    ],
  ])
  const roster = {
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 2_000,
    units: [{ entryId: 'squad', choices: { 'terminators/gunner/heavy': 'cyclone' } }],
  }

  expect(calculateRosterPrice(roster, catalogue, null)?.units[0]?.points).toBe(110)
})

it('charges MFM only for the optional copy of required wargear', () => {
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
  catalogue.mfm = new Map([
    [
      'test-catalogue',
      {
        slug: 'test-catalogue',
        version: '1.5',
        units: [
          {
            name: 'Tank',
            pricing: [{ range: '[1,)', costs: [{ models: 1, points: 95 }] }],
            wargear: [{ item: 'Multi-melta', points: 10 }],
          },
        ],
      },
    ],
  ])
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

it('prices a Legends datasheet from the field manual entry that names it without the suffix', () => {
  const catalogue = bookOf({ selectionEntries: [{ id: 'shroud', name: 'Night Shroud [Legends]', type: 'model', costs: points(150) }] })
  catalogue.mfm = new Map([
    [
      'test-catalogue',
      {
        slug: 'test-catalogue',
        version: '1.6',
        units: [{ name: 'Night Shroud', legends: true, pricing: [{ range: '[1,)', costs: [{ models: 1, points: 140 }] }] }],
      },
    ],
  ])
  expect(priceOf(catalogue, 'cat', 'shroud')).toBe(140)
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
  catalogue.mfm = new Map([
    [
      'test-catalogue',
      {
        slug: 'test-catalogue',
        version: '1.6',
        units: [{ name: 'Sentry Battery', pricing: [{ range: '[1,)', costs: [{ models: 1, points: 30 }] }] }],
      },
    ],
  ])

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

describe('a catalogue pick on the current rules version, priced by VS Data’s calculation', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const valiant = 'black-templars.gladiator-valiant'
  const construction = {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'test' },
    unavailable: [],
    definitions: {
      faction: { host: record('Host', {}), rival: record('Rival', {}), 'black-templars': record('Black Templars', {}) },
      detachment: { 'host.guard': record('Guard', { faction: 'host' }), 'host.wall': record('Wall', { faction: 'host' }) },
      enhancement: {
        'host.guard.banner': record('Banner', { detachment: 'host.guard', type: 'model', eligibility: { anyOf: [{}] } }),
        'host.wall.banner': record('Banner', { detachment: 'host.wall', type: 'model', eligibility: { anyOf: [{}] } }),
        'host.guard.pending': record('Pending', { detachment: 'host.guard', type: 'model', eligibility: { anyOf: [{}] } }),
      },
      unit: {
        'host.tank': record('Tank', { faction: 'host', keywords: [], sizes: [1] }),
        'host.hero': record('Hero', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }),
        'host.pack': record('Pack', { faction: 'host', keywords: [], sizes: [3, 6] }),
        'host.gunship': record('Gunship', { faction: 'host', keywords: [], sizes: [1] }),
        [valiant]: record('Gladiator Valiant', { faction: 'black-templars', keywords: [], sizes: [1] }),
      },
      model: {
        'host.pack.hunter': record('Hunter', { unit: 'host.pack', min: 3, max: 6, wargear: {} }),
        'host.pack.hound': record('Hound', { unit: 'host.pack', min: 0, max: 3, wargear: {} }),
      },
      wargear: {
        'host.tank.multi-melta': record('Multi-melta', {}),
        'host.gunship.multi-melta': record('Multi-melta', {}),
        'host.gunship.mounted-multi-melta': record('Multi melta', {}),
        [`${valiant}.multi-melta`]: record('Multi-melta', {}),
      },
    },
    points: [
      {
        id: 'test',
        factions: [
          {
            id: 'host',
            detachments: [
              {
                id: 'host.guard',
                dp: 1,
                enhancements: [
                  { id: 'host.guard.banner', points: 10 },
                  // A price whose record is missing, and a record whose price is not settled.
                  { id: 'host.guard.ghost', points: 10 },
                  { id: 'host.guard.pending', points: { unresolved: 'not yet priced' } },
                ],
              },
              { id: 'host.wall', dp: 1, enhancements: [{ id: 'host.wall.banner', points: 25 }] },
            ],
            units: [
              {
                id: 'host.tank',
                name: 'Tank',
                tiers: [
                  {
                    copies: { from: 1, to: 2 },
                    costs: [
                      { composition: 'as Imperium', models: 1, points: 120 },
                      { composition: 'in the Guard Detachment', models: 1, points: 90 },
                      { composition: 'in an army of Host', models: 1, points: 100 },
                    ],
                  },
                  { copies: { from: 3 }, costs: [{ models: 1, points: 130 }] },
                ],
                wargear: [{ item: 'host.tank.multi-melta', points: 10 }],
              },
              { id: 'host.hero', name: 'Hero', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 80 }] }] },
              {
                id: 'host.gunship',
                name: 'Gunship',
                tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 100 }] }],
                wargear: [
                  { item: 'host.gunship.multi-melta', points: 10 },
                  { item: 'host.gunship.mounted-multi-melta', points: { unresolved: 'not yet priced' } },
                ],
              },
              {
                id: 'host.pack',
                name: 'Pack',
                tiers: [
                  {
                    copies: { from: 1 },
                    costs: [
                      { models: 3, points: 60 },
                      { models: 6, points: 115, mix: { 'host.pack.hunter': 3, 'host.pack.hound': 3 } },
                      { models: 6, points: 170, mix: { 'host.pack.hunter': 6 } },
                    ],
                  },
                ],
              },
            ],
          },
          {
            id: 'black-templars',
            detachments: [],
            units: [
              {
                id: valiant,
                name: 'Gladiator Valiant',
                tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 200 }] }],
                wargear: [{ item: `${valiant}.multi-melta`, points: 15 }],
              },
            ],
          },
        ],
      },
    ],
  }
  const ids = {
    books: { cat: 'host', other: 'rival' },
    detachments: { 'bs-guard': 'host.guard', 'bs-wall': 'host.wall' },
    units: { tank: 'host.tank', hero: 'host.hero', pack: 'host.pack', gunship: 'host.gunship', valiant, 'armed-valiant': valiant },
    enhancements: {
      'host.guard/bs-banner': 'host.guard.banner',
      'host.wall/bs-wall-banner': 'host.wall.banner',
      'host.guard/bs-ghost': 'host.guard.ghost',
      'host.guard/bs-lost': 'host.guard.lost',
      'host.guard/bs-pending': 'host.guard.pending',
    },
  }
  const names: Record<string, string> = {
    tank: 'Tank',
    hero: 'Hero',
    pack: 'Pack',
    gunship: 'Gunship',
    valiant: 'Gladiator Valiant',
    'armed-valiant': 'Armed Gladiator Valiant',
    'bs-banner': 'Banner',
    'bs-wall-banner': 'Banner',
    'bs-ghost': 'Ghost',
    'bs-lost': 'Lost',
    'bs-pending': 'Pending',
  }
  const nameOf = (id: string) => names[id]
  const multiMeltas = (min: number, max: number) => ({
    id: 'melta',
    name: 'Multi-melta',
    type: 'upgrade' as const,
    costs: points(0),
    constraints: [
      { id: 'melta-min', type: 'min' as const, value: min, field: 'selections', scope: 'parent' },
      { id: 'melta-max', type: 'max' as const, value: max, field: 'selections', scope: 'parent' },
    ],
  })
  const vsBook = {
    ...bookOf({
      selectionEntries: [
        { id: 'tank', name: 'Tank', type: 'model', costs: points(100), selectionEntries: [multiMeltas(0, 1)] },
        { id: 'gunship', name: 'Gunship', type: 'model', costs: points(100), selectionEntries: [multiMeltas(1, 1)] },
        { id: 'valiant', name: 'Gladiator Valiant', type: 'model', costs: points(200), selectionEntries: [multiMeltas(2, 2)] },
        { id: 'armed-valiant', name: 'Armed Gladiator Valiant', type: 'model', costs: points(200), selectionEntries: [multiMeltas(3, 3)] },
        {
          id: 'hero',
          name: 'Hero',
          type: 'model',
          costs: points(80),
          selectionEntryGroups: [
            {
              id: 'enhancements',
              name: 'Enhancements',
              constraints: [{ id: 'enhancements-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              selectionEntries: ['Banner', 'Ghost', 'Lost', 'Pending'].map((name) => ({
                id: `bs-${name.toLowerCase()}`,
                name,
                type: 'upgrade' as const,
                costs: points(15),
              })),
            },
          ],
        },
        {
          id: 'pack',
          name: 'Pack',
          type: 'unit',
          costs: points(60),
          selectionEntries: [
            {
              id: 'body',
              name: 'Body',
              type: 'model',
              constraints: [
                { id: 'body-min', type: 'min', value: 3, field: 'selections', scope: 'parent' },
                { id: 'body-max', type: 'max', value: 6, field: 'selections', scope: 'parent' },
              ],
            },
          ],
        },
      ],
    }),
    vsRoster: vsRosterData(construction, ids, null, nameOf),
    vsPoints: vsPointsIndex(vsDataDefinitions(construction), ids, null, nameOf),
  }
  const price = (
    entryId: string,
    { book = 'cat', detachments = [] as string[], models = undefined as number | undefined, copy = 1, choices = {} } = {},
  ) => {
    const built = buildUnit(entryId, vsBook.index, models, choices, { primaryCatalogueId: book, mustering: true, floor: true })!
    const priced = detachments.flatMap((id) => vsMfmDetachment(vsBook.vsPoints, id) ?? [])
    return vsDataUnitPoints(vsBook, book, entryId, detachments, priced, built, copy)
  }

  it.each([
    ['at its own army’s row', 'tank', {}, 100],
    ['at the row of a Detachment the list holds', 'tank', { detachments: ['bs-guard'] }, 90],
    ['in another faction’s army, at the row for other armies', 'tank', { book: 'other' }, 120],
    ['as a later copy, at that copy’s tier', 'tank', { copy: 3 }, 130],
    ['with each priced item it takes', 'tank', { choices: { melta: '1' } }, 110],
    ['leaving free the items VS Data’s price leaves out', 'valiant', {}, 200],
    ['charging an item past those VS Data’s price leaves out', 'armed-valiant', {}, 215],
    ['at a size no mix of models decides', 'pack', { models: 3 }, 60],
    ['matching an item only among those VS Data prices', 'gunship', {}, 110],
  ])('prices it %s', (_, entryId, context, expected) => {
    expect(price(entryId, context)).toBe(expected)
  })

  it('leaves a size priced by its mix of models unpriced when the pick is read by its size alone', () => {
    expect(price('pack', { models: 6 })).toBeNull()
  })

  it('prices an Enhancement by the VS Data record its option is filed as, though another Detachment names one alike', () => {
    expect(price('hero', { detachments: ['bs-guard', 'bs-wall'], choices: { enhancements: 'bs-banner' } })).toBe(90)
  })

  // The saved-pick translator tolerates a filed Enhancement VS Data can't price yet, so the pick keeps the price it lists.
  it.each([
    ['whose record is missing, at the price the Detachment lists', 'bs-ghost', 90],
    ['with neither a record nor a price, at its catalogue option’s price', 'bs-lost', 95],
    ['whose price is not settled, at its catalogue option’s price', 'bs-pending', 95],
  ])('prices an Enhancement filed %s', (_, option, expected) => {
    expect(price('hero', { detachments: ['bs-guard'], choices: { enhancements: option } })).toBe(expected)
  })
})
