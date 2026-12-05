import { expect, it } from 'vitest'
import { vsDataUnitSchema, type VsDataUnit } from '../../../../shared/vsData'
import { baseLabel, baseNeeds, carrierKinds, loadoutKinds, type BaseKind } from './baseNeeds'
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
    [null, '25mm', 'Trooper ×4'],
    [null, '40mm', 'Heavy gun'],
    [null, '50mm', 'Hound'],
    [null, '75×42mm oval', 'Lord'],
  ])
})

it('counts a unit with nothing to choose from the models its pick resolved to', () => {
  const bases = [
    {
      size: {
        byModel: [
          { models: ['Neurogaunt Nodebeast'], size: { diameter: 28.5 } },
          { models: ['Neurogaunt'], size: { diameter: 25 } },
        ],
      },
    },
  ]
  const claws = [{ name: 'Chitinous claws and teeth', count: 1 }]
  const carriers = [
    { name: 'Neurogaunt', models: 11, weapons: claws },
    { name: 'Neurogaunt Nodebeast', models: 1, weapons: claws },
    { name: 'Neurogaunts', models: 1, weapons: [], unitWide: true },
  ]

  expect(read(bases, carrierKinds(carriers))).toEqual([
    [1, '28.5mm', 'Neurogaunt Nodebeast'],
    [11, '25mm', 'Neurogaunt ×11'],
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
  const bases = vsDataUnitSchema.shape.bases.parse([{ size: { flyingBase: 'large', diameter: 60 } }])

  expect(read(bases, cards(card('Falcon', 1)))).toEqual([[1, '60mm large flying base', null]])
})
