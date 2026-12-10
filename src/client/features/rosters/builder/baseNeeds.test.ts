import { expect, it } from 'vitest'
import { shelfOf } from '../../../../server/catalogue.fixtures'
import type { LoadedCatalogue } from '../../../../shared/catalogueIndex'
import { calculateRosterPrice } from '../../../../shared/pricing'
import { rosterLoadoutDatasheets } from '../../../../shared/rosterReads'
import { vsDataUnitSchema, type VsDataUnit } from '../../../../shared/vsData'
import { vsCurrentOf } from '../../../../shared/vsCurrent'
import { vsRosterData } from '../../../../shared/vsDataLegality'
import { baseLabel, baseNeeds, carrierKinds, loadoutKinds, pickKinds, type BaseKind } from './baseNeeds'
import type { LoadoutChoice, LoadoutModel } from './loadoutModel'

// Bases as VS Data's release records them for each unit, and model cards as the loadout builds them.
const card = (name: string, models: number, fixed: LoadoutModel['fixed'] = []): LoadoutModel => ({
  name,
  fixed,
  members: [{ id: name, choiceKey: null, baseCount: models }],
  rows: [],
})
const cards = (...models: LoadoutModel[]) => loadoutKinds({ models, choices: [] })

/** Each row as the card reads it: how many, the sizes, and whose. */
const read = (bases: VsDataUnit['bases'], kinds: BaseKind[], models = kinds.reduce((sum, kind) => sum + kind.count, 0)) =>
  baseNeeds(bases, kinds, models)?.map((need) => [
    need.count,
    need.sizes.map((each) => Object.values(baseLabel(each)).filter(Boolean).join(' ')).join(' or '),
    need.who,
  ])

it('gives the models holding wargear its base and everyone else the unit’s own', () => {
  // A squad's specialists, one model each: the arquebus Ranger is a model of the Rangers' card, counted by its choice.
  const special: LoadoutChoice = {
    key: 'special',
    name: 'Specialists',
    chosen: 'arquebus',
    optional: true,
    carried: false,
    room: 3,
    uniform: false,
    owner: null,
    options: ['arc-rifle', 'arquebus', 'plasma-caliver'].map((id) => ({
      id,
      name: id,
      points: 0,
      count: id === 'arquebus' ? 1 : 0,
      min: 0,
      max: 1,
    })),
  }
  const rangers: LoadoutModel = {
    name: 'Skitarii Ranger',
    fixed: [{ name: 'Galvanic rifle', count: 8 }],
    members: [
      { id: 'ranger', choiceKey: null, baseCount: 8 },
      ...special.options.map((option) => ({ id: option.id, choiceKey: 'special', baseCount: 0 })),
    ],
    rows: [{ name: 'Transuranic arquebus', choiceKey: 'special', optionId: 'arquebus' }],
  }
  const bases = [
    { size: { size: { diameter: 25 }, withWargear: [{ wargear: ['Transuranic arquebus'], size: { length: 60, width: 35.5 } }] } },
  ]

  expect(read(bases, loadoutKinds({ models: [rangers, card('Skitarii Ranger Alpha', 1)], choices: [special] }))).toEqual([
    [9, '25mm', 'Everyone else'],
    [1, '60×35.5mm oval', 'Transuranic arquebus'],
  ])
})

it('moves only the models of a line that hold its wargear', () => {
  const bases = [
    {
      size: {
        byModel: [
          { models: ['Sergeant'], size: { diameter: 32 } },
          { models: ['Trooper'], size: { size: { diameter: 25 }, withWargear: [{ wargear: ['Heavy gun'], size: { diameter: 40 } }] } },
        ],
      },
    },
  ]

  expect(read(bases, cards(card('Sergeant', 1, [{ name: 'Heavy gun' }]), card('Trooper', 4, [{ name: 'Heavy gun', count: 1 }])))).toEqual([
    [1, '32mm', 'Sergeant'],
    [3, '25mm', 'Trooper ×4'],
    [1, '40mm', 'Heavy gun'],
  ])
})

it('counts each model a line names, with the loadout’s wargear cards under their model', () => {
  const bases = [
    {
      size: {
        byModel: [
          { models: ['Jakhal', 'Jakhal Pack Leader'], size: { diameter: 28.5 } },
          { models: ['Dishonoured'], size: { diameter: 40 } },
        ],
      },
    },
  ]

  expect(
    read(bases, cards(card('Jakhal w/ mauler chainblade', 4), card('Jakhal', 4), card('Jakhal Pack Leader', 1), card('Dishonoured', 1))),
  ).toEqual([
    [9, '28.5mm', 'Jakhal ×8, Jakhal Pack Leader'],
    [1, '40mm', 'Dishonoured'],
  ])
})

it('puts a model on the line naming its wargear before a line naming the model alone', () => {
  const bases = [
    { models: ['Trooper with Heavy Gun and Pistol'], size: { diameter: 40 } },
    { models: ['Trooper', 'Sergeant'], size: { diameter: 25 } },
  ]

  expect(read(bases, cards(card('Trooper w/ heavy gun', 1), card('Sergeant', 3)))).toEqual([
    [1, '40mm', 'Trooper'],
    [3, '25mm', 'Sergeant ×3'],
  ])
})

it('leaves counts out where a model could stand on lines of different sizes', () => {
  const infiltrator = (wargear: string) => `Kill Team Infiltrator with ${wargear}`
  const bases = [
    {
      size: {
        byModel: [
          { models: [infiltrator('Deathwatch Marksman Bolt Carbine and Bolt Pistol')], size: { diameter: 32 } },
          { models: [infiltrator('Bolt Sniper Rifle and Bolt Pistol')], size: { diameter: 40 } },
        ],
      },
    },
  ]

  // The catalogue's one card for every Infiltrator, snipers among them.
  expect(read(bases, cards(card('Kill Team Infiltrator', 10)))).toEqual([
    [null, '32mm', infiltrator('Deathwatch Marksman Bolt Carbine and Bolt Pistol')],
    [null, '40mm', infiltrator('Bolt Sniper Rifle and Bolt Pistol')],
  ])
})

it('keeps the wargear that tells apart models of one name on different sizes', () => {
  const unit = 'deathwatch.spectrus-kill-team'
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const infiltrator = (wargear: string) => `Kill Team Infiltrator with ${wargear}`
  const kinds = {
    sniper: {
      name: infiltrator('Bolt Sniper Rifle, Bolt Pistol and Ceramite Fists'),
      count: 2,
      arms: ['bolt-sniper-rifle', 'bolt-pistol', 'ceramite-fists'],
    },
    marksman: {
      name: infiltrator('Deathwatch Marksman Bolt Carbine, Bolt Pistol and Ceramite Fists'),
      count: 4,
      arms: ['deathwatch-marksman-bolt-carbine', 'bolt-pistol', 'ceramite-fists'],
    },
    occulus: {
      name: infiltrator('Deathwatch Occulus Bolt Carbine, Bolt Pistol and Paired Combat Blades'),
      count: 2,
      arms: ['deathwatch-occulus-bolt-carbine', 'bolt-pistol', 'paired-combat-blades'],
    },
    special: {
      name: infiltrator('Special-issue Bolt Pistol and Combat Knife'),
      count: 2,
      arms: ['special-issue-bolt-pistol', 'combat-knife'],
    },
  }
  const modelId = (kind: keyof typeof kinds) => `${unit}.${kind}`
  const wargear = (id: string) => `${unit}.${id}`
  const pieces = new Set([...Object.values(kinds).flatMap((kind) => kind.arms), 'las-fusil', 'instigator-bolt-carbine'])
  const swap = `${unit}.sniper-bolt-sniper-rifle`
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { deathwatch: record('Deathwatch', {}) },
        unit: { [unit]: record('Spectrus Kill Team', { faction: 'deathwatch', keywords: ['INFANTRY'], sizes: [10] }) },
        model: Object.fromEntries(
          (Object.keys(kinds) as (keyof typeof kinds)[]).map((kind) => [
            modelId(kind),
            record(kinds[kind].name, {
              unit,
              min: kinds[kind].count,
              max: kinds[kind].count,
              wargear: Object.fromEntries(kinds[kind].arms.map((arm) => [wargear(arm), 1])),
            }),
          ]),
        ),
        wargear: Object.fromEntries([...pieces].map((piece) => [wargear(piece), record(piece, {})])),
        'roster-option': {
          [swap]: record('Bolt Sniper Rifle', {
            unit,
            carrier: modelId('sniper'),
            choices: [wargear('instigator-bolt-carbine'), wargear('las-fusil')],
            choose: { min: 0, max: 1 },
            per: 'carrier',
            replaces: { [wargear('bolt-sniper-rifle')]: 1 },
          }),
        },
      },
    },
    { books: { cat: 'deathwatch' }, detachments: {}, units: { spectrus: unit }, enhancements: {} },
    null,
    () => 'Spectrus Kill Team',
  )
  const book = shelfOf({
    selectionEntries: [
      {
        id: 'spectrus',
        name: 'Spectrus Kill Team',
        type: 'unit',
        selectionEntries: [
          {
            id: 'infiltrator',
            name: 'Kill Team Infiltrator',
            type: 'model',
            constraints: [
              { id: 'min', type: 'min' as const, value: 10, field: 'selections', scope: 'parent' },
              { id: 'max', type: 'max' as const, value: 10, field: 'selections', scope: 'parent' },
            ],
          },
        ],
      },
    ],
  })
  const loaded = { ...book, vsRoster, vs: vsCurrentOf(vsRoster, 'mfm-1-7') } as unknown as LoadedCatalogue
  const models = Object.fromEntries((Object.keys(kinds) as (keyof typeof kinds)[]).map((kind) => [modelId(kind), kinds[kind].count]))
  const list = {
    catalogueId: 'cat',
    detachmentIds: [] as string[],
    picks: [{ entryId: 'spectrus', vs: { models, options: { [swap]: { [wargear('las-fusil')]: 2 } } } }],
  }
  const priced = calculateRosterPrice(
    { ...list, disposition: null, limit: 2000, waivedRules: ['warlord' as const], units: list.picks },
    loaded,
    null,
  )!.units[0]!
  const sheets = rosterLoadoutDatasheets(loaded, { ...list, entryId: 'spectrus', pickIndex: 0 }, null)
  const bases = [
    {
      size: {
        byModel: [
          { models: [kinds.marksman.name, kinds.occulus.name, kinds.special.name], size: { diameter: 32 } },
          { models: [kinds.sniper.name], size: { diameter: 40 } },
        ],
      },
    },
  ]

  expect(read(bases, pickKinds(priced, sheets, true), priced.size.models)).toEqual([
    [
      8,
      '32mm',
      'Kill Team Infiltrator with Deathwatch Marksman Bolt Carbine ×4, Kill Team Infiltrator with Deathwatch Occulus Bolt Carbine ×2, Kill Team Infiltrator with Special-issue Bolt Pistol ×2',
    ],
    [2, '40mm', 'Kill Team Infiltrator with Bolt Sniper Rifle ×2'],
  ])
})

it('ignores a model card the pick fields none of', () => {
  const bases = [
    { models: ['Sergeant'], size: { diameter: 32 } },
    { models: ['Trooper'], size: { diameter: 25 } },
  ]

  expect(read(bases, cards(card('Sergeant', 1), card('Trooper', 4), card('Gunner', 0)))).toEqual([
    [1, '32mm', 'Sergeant'],
    [4, '25mm', 'Trooper ×4'],
  ])
})

it('shows every size without counts where a model stands on no line', () => {
  const bases = [
    { models: ['Trooper'], size: { size: { diameter: 25 }, withWargear: [{ wargear: ['Heavy gun'], size: { diameter: 40 } }] } },
    { models: ['Hound'], size: { diameter: 50 } },
    { models: ['Lord'], size: { length: 75, width: 42 } },
  ]

  // Nothing names the Pack Leader, who may be the Hound, the Lord, or holding a heavy gun.
  expect(read(bases, cards(card('Trooper', 4), card('Pack Leader', 1)))).toEqual([
    [null, '25mm', 'Trooper'],
    [null, '40mm', 'Heavy gun'],
    [null, '50mm', 'Hound'],
    [null, '75×42mm oval', 'Lord'],
  ])
})

/**
 * A twelve-model Neurogaunt pick VS Data built, priced and read as the loadout pane gets it. Where the release fixes
 * each model's count at each size, as it does, the pick has nothing to choose; with only each model's bounds, which
 * can't split twelve on their own, the pane shows a card for each model.
 */
function neurogaunts(fixed: boolean) {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const exactly = (bySize: Record<number, number>) =>
    fixed ? { bySize: Object.entries(bySize).map(([size, count]) => ({ size: Number(size), min: count, max: count })) } : {}
  const claws = { wargear: { 'hive.brood.claws': 1 } }
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { hive: record('Hive', {}) },
        unit: { 'hive.brood': record('Neurogaunts', { faction: 'hive', keywords: ['INFANTRY'], sizes: [11, 12, 22] }) },
        model: {
          'hive.brood.gaunt': record('Neurogaunt', {
            unit: 'hive.brood',
            min: 10,
            max: 20,
            ...exactly({ 11: 10, 12: 11, 22: 20 }),
            ...claws,
          }),
          'hive.brood.node': record('Neurogaunt Nodebeast', {
            unit: 'hive.brood',
            min: 1,
            max: 2,
            ...exactly({ 11: 1, 12: 1, 22: 2 }),
            ...claws,
          }),
        },
        wargear: { 'hive.brood.claws': record('Chitinous claws and teeth', {}) },
      },
    },
    { books: { cat: 'hive' }, detachments: {}, units: { brood: 'hive.brood' }, enhancements: {} },
    null,
    () => 'Neurogaunts',
  )
  const bounded = (min: number, max: number) => [
    { id: 'min', type: 'min' as const, value: min, field: 'selections', scope: 'parent' },
    { id: 'max', type: 'max' as const, value: max, field: 'selections', scope: 'parent' },
  ]
  // The catalogue's tree, whose carriers name no VS Data model.
  const book = shelfOf({
    selectionEntries: [
      {
        id: 'brood',
        name: 'Neurogaunts',
        type: 'unit',
        selectionEntries: [
          { id: 'gaunt', name: 'Neurogaunt', type: 'model', constraints: bounded(10, 20) },
          { id: 'node', name: 'Neurogaunt Nodebeast', type: 'model', constraints: bounded(1, 2) },
        ],
      },
    ],
  })
  const loaded = { ...book, vsRoster, vs: vsCurrentOf(vsRoster, 'mfm-1-7') } as unknown as LoadedCatalogue
  const list = {
    catalogueId: 'cat',
    detachmentIds: [] as string[],
    picks: [{ entryId: 'brood', vs: { models: { 'hive.brood.gaunt': 11, 'hive.brood.node': 1 }, options: {} } }],
  }
  const unit = calculateRosterPrice(
    { ...list, disposition: null, limit: 2000, waivedRules: ['warlord' as const], units: list.picks },
    loaded,
    null,
  )!.units[0]!
  return {
    bases: [
      {
        size: {
          byModel: [
            { models: ['Neurogaunt Nodebeast'], size: { diameter: 28.5 } },
            { models: ['Neurogaunt'], size: { diameter: 25 } },
          ],
        },
      },
    ],
    unit,
    sheets: rosterLoadoutDatasheets(loaded, { ...list, entryId: 'brood', pickIndex: 0 }, null),
  }
}

it('counts a VS Data pick with nothing to choose from the models the loadout’s read resolves it to', () => {
  const { bases, unit, sheets } = neurogaunts(true)

  expect(read(bases, pickKinds(unit, sheets, true), unit.size.models)).toEqual([
    [1, '28.5mm', 'Neurogaunt Nodebeast'],
    [11, '25mm', 'Neurogaunt ×11'],
  ])
})

it('counts a pick with model cards from its cards, before its datasheet loads', () => {
  const { bases, unit } = neurogaunts(false)

  expect(read(bases, pickKinds(unit, undefined, true), unit.size.models)).toEqual([
    [1, '28.5mm', 'Neurogaunt Nodebeast'],
    [11, '25mm', 'Neurogaunt ×11'],
  ])
})

it('never counts a VS Data pick from the catalogue’s models', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { knights: record('Knights', {}) },
        unit: { 'knights.rex': record('Canis Rex', { faction: 'knights', keywords: ['VEHICLE'], sizes: [1] }) },
        model: { 'knights.rex.rex': record('Canis Rex', { unit: 'knights.rex', min: 1, max: 1, wargear: {} }) },
      },
    },
    { books: { cat: 'knights' }, detachments: {}, units: { rex: 'knights.rex' }, enhancements: {} },
    null,
    () => 'Canis Rex',
  )
  const one = [
    { id: 'min', type: 'min' as const, value: 1, field: 'selections', scope: 'parent' },
    { id: 'max', type: 'max' as const, value: 1, field: 'selections', scope: 'parent' },
  ]
  // The catalogue's tree, which names no VS Data model and fields the Knight's pilot, for a pick VS Data built.
  const book = shelfOf({
    selectionEntries: [
      {
        id: 'rex',
        name: 'Canis Rex',
        type: 'unit',
        selectionEntries: [
          { id: 'knight', name: 'Canis Rex', type: 'model', constraints: one },
          { id: 'pilot', name: 'Sir Hekhtur', type: 'model', constraints: one },
        ],
      },
    ],
  })
  const loaded = { ...book, vsRoster, vs: vsCurrentOf(vsRoster, 'mfm-1-7') } as unknown as LoadedCatalogue
  const list = {
    catalogueId: 'cat',
    detachmentIds: [] as string[],
    picks: [{ entryId: 'rex', vs: { models: { 'knights.rex.rex': 1 }, options: {} } }],
  }
  const unit = calculateRosterPrice(
    { ...list, disposition: null, limit: 2000, waivedRules: ['warlord' as const], units: list.picks },
    loaded,
    null,
  )!.units[0]!
  const sheets = rosterLoadoutDatasheets(loaded, { ...list, entryId: 'rex', pickIndex: 0 }, null)

  expect(read([{ size: { length: 170, width: 109 } }], pickKinds(unit, sheets, true), unit.size.models)).toEqual([
    [1, '170×109mm oval', null],
  ])
})

it('counts a one-size unit while its datasheet loads, naming no one where a line names nobody', () => {
  const bases = [{ size: { diameter: 25 } }, { models: ['Minka Lesk'], size: { diameter: 25 } }]

  expect(read(bases, carrierKinds(undefined, true), 5)).toEqual([[5, '25mm', null]])
})

it('shows no row for a pick of no models', () => {
  const bases = [{ size: { length: 170, width: 109 } }]
  const stale = carrierKinds({ carriers: [], vsCarriers: [{ name: 'Canis Rex', model: 'knights.rex.rex', models: 1, weapons: [] }] }, true)

  expect(read(bases, [], 0)).toEqual([])
  expect(read(bases, stale, 0)).toEqual([])
})

it('stands every model on the one size all its lines take, naming the pick’s models', () => {
  const bases = [
    { models: ['Attack Bike'], size: { length: 75, width: 42 } },
    { models: ['Space Marine Bikers'], size: { length: 75, width: 42 } },
  ]

  // No line names the Sergeant, and the pick fields no Attack Bike.
  expect(read(bases, cards(card('Biker Sergeant', 1), card('Space Marine Bikers', 2)))).toEqual([
    [3, '75×42mm oval', 'Biker Sergeant, Space Marine Bikers ×2'],
  ])
})

it('shows no counts where the models counted are not the pick’s', () => {
  const bases = [
    { models: ['Nob on Smasha Squig'], size: { length: 90, width: 52.5 } },
    { models: ['Squighog Boy'], size: { diameter: 75 } },
  ]

  // The models of the pick before it grew to eight, while its new datasheet loads.
  expect(read(bases, cards(card('Nob on Smasha Squig', 1), card('Squighog Boy', 3)), 8)).toEqual([
    [null, '90×52.5mm oval', 'Nob on Smasha Squig'],
    [null, '75mm', 'Squighog Boy'],
  ])
})

it('shows no counts where a card naming no wargear may hold models another size names by theirs', () => {
  const bases = [
    { models: ['Kill Team Infiltrators'], size: { diameter: 32 } },
    { models: ['Kill Team Infiltrator with Bolt Sniper Rifle and Bolt Pistol'], size: { diameter: 40 } },
  ]

  expect(read(bases, cards(card('Kill Team Infiltrator', 7)))).toEqual([
    [null, '32mm', 'Kill Team Infiltrators'],
    [null, '40mm', 'Kill Team Infiltrator with Bolt Sniper Rifle and Bolt Pistol'],
  ])
})

it('keeps a model that two sizes name off the line naming nobody', () => {
  const bases = [
    { models: ['Trooper with Carbine'], size: { diameter: 32 } },
    { models: ['Trooper with Sniper Rifle'], size: { diameter: 40 } },
    { size: { diameter: 25 } },
  ]

  expect(read(bases, cards(card('Trooper', 5)))).toEqual([
    [null, '32mm', 'Trooper with Carbine'],
    [null, '40mm', 'Trooper with Sniper Rifle'],
    [null, '25mm', null],
  ])
})

it('merges models that share a size', () => {
  const bases = [
    { models: ['Beastmaster'], size: { flyingBase: 'small' as const } },
    { models: ['Clawed Fiends'], size: { diameter: 40 } },
    { models: ['Khymerae'], size: { diameter: 40 } },
  ]

  expect(read(bases, cards(card('Beastmaster', 1), card('Clawed Fiends', 1), card('Khymerae', 2)))).toEqual([
    [1, '32mm small flying base', 'Beastmaster'],
    [3, '40mm', 'Clawed Fiends, Khymerae ×2'],
  ])
})

it('shows the diameter a release gives a named flying base', () => {
  const bases = vsDataUnitSchema.shape.bases.parse([{ size: { flyingBase: 'small', diameter: 40 } }])

  expect(read(bases, cards(card('Falcon', 1)))).toEqual([[1, '40mm small flying base', null]])
})
