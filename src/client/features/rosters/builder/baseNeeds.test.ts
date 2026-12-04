import { expect, it } from 'vitest'
import { vsDataUnitSchema, type VsDataUnit } from '../../../../shared/vsData'
import { baseLabel, baseNeeds } from './baseNeeds'
import type { LoadoutChoice, LoadoutModel } from './loadoutModel'

// Bases and models as VS Data's release records them for each unit.
const kind = (name: string, models: number, rows: LoadoutModel['rows'] = [], fixed: LoadoutModel['fixed'] = []): LoadoutModel => ({
  name,
  fixed,
  members: [{ id: name, choiceKey: null, baseCount: models }],
  rows,
})
const taken = (key: string, id: string, count: number): LoadoutChoice => ({
  key,
  name: key,
  chosen: '',
  optional: true,
  carried: false,
  room: 1,
  uniform: false,
  owner: null,
  options: [{ id, name: id, points: 0, count, min: 0, max: 1 }],
})
const vsModel = (name: string, min: number, max: number) => ({ name, min, max, wargear: [] })

/** Each row as the card reads it: how many, the sizes, and whose. */
const read = (
  unit: { bases: VsDataUnit['bases']; models?: VsDataUnit['models'] },
  models: LoadoutModel[],
  size: number,
  choices: LoadoutChoice[] = [],
) =>
  baseNeeds({ models: [], ...unit }, { models, choices, size: { models: size } })?.map((need) => [
    need.count,
    need.sizes.map((each) => Object.values(baseLabel(each)).filter(Boolean).join(' ')).join(' or '),
    need.who,
  ])

it('gives the models holding wargear its base and everyone else the unit’s own', () => {
  const bases = [
    { size: { size: { diameter: 25 }, withWargear: [{ wargear: ['Transuranic arquebus'], size: { length: 60, width: 35.5 } }] } },
  ]
  const rangers = kind('Skitarii Ranger', 9, [{ name: 'Transuranic arquebus', choiceKey: 'special', optionId: 'arquebus' }])

  expect(read({ bases }, [rangers, kind('Skitarii Ranger Alpha', 1)], 10, [taken('special', 'arquebus', 1)])).toEqual([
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
  // The Sergeant's heavy guns are a pair, and he stands on his own base.
  const models = [kind('Sergeant', 1, [], [{ name: 'Heavy gun', count: 2 }]), kind('Trooper', 4, [], [{ name: 'Heavy gun', count: 1 }])]

  expect(read({ bases }, models, 5)).toEqual([
    [1, '32mm', 'Sergeant'],
    [3, '25mm', 'Trooper ×4'],
    [1, '40mm', 'Heavy gun'],
  ])
})

it('counts each model a line names, with the loadout’s wargear kinds under their model', () => {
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
  const models = [kind('Jakhal w/ mauler chainblade', 4), kind('Jakhal', 4), kind('Jakhal Pack Leader', 1), kind('Dishonoured', 1)]

  expect(read({ bases }, models, 10)).toEqual([
    [9, '28.5mm', 'Jakhal ×8, Jakhal Pack Leader'],
    [1, '40mm', 'Dishonoured'],
  ])
})

it('finds models the loadout names by less of their wargear on the line that names them in full', () => {
  const infiltrator = (wargear: string) => `Kill Team Infiltrator ${wargear}`
  const bases = [
    {
      size: {
        byModel: [
          {
            models: [
              infiltrator('with Deathwatch Marksman Bolt Carbine, Bolt Pistol and Ceramite Fists'),
              infiltrator('with Deathwatch Occulus Bolt Carbine, Bolt Pistol and Paired Combat Blades'),
              infiltrator('with Special-issue Bolt Pistol and Combat Knife'),
            ],
            size: { diameter: 32 },
          },
          { models: [infiltrator('with Bolt Sniper Rifle, Bolt Pistol and Ceramite Fists')], size: { diameter: 40 } },
        ],
      },
    },
  ]
  // As the catalogue's loadout names them.
  const models = [
    kind(infiltrator('w/ bolt sniper rifle'), 2),
    kind(infiltrator('w/ marksman bolt carbine'), 4),
    kind(infiltrator('w/ occulus bolt carbine'), 2),
    kind(infiltrator('w/ combat knife'), 2),
  ]

  expect(read({ bases }, models, 10)).toEqual([
    [8, '32mm', 'Kill Team Infiltrator ×8'],
    [2, '40mm', 'Kill Team Infiltrator ×2'],
  ])
})

it('merges models that share a size and drops the ones the loadout leaves out', () => {
  const bases = [
    { models: ['Beastmaster'], size: { flyingBase: 'small' as const } },
    { models: ['Clawed Fiends'], size: { diameter: 40 } },
    { models: ['Khymerae'], size: { diameter: 40 } },
    { models: ['Razorwing Flocks'], size: { diameter: 40 } },
  ]
  const models = [kind('Beastmaster', 1), kind('Clawed Fiends', 1), kind('Khymerae', 2), kind('Razorwing Flocks', 0)]

  expect(read({ bases }, models, 4)).toEqual([
    [1, '32mm small flying base', 'Beastmaster'],
    [3, '40mm', 'Clawed Fiends, Khymerae ×2'],
  ])
})

it('counts a unit with nothing to choose from the models its size fields', () => {
  const bases = [
    { models: ['Nob on Smasha Squig'], size: { length: 90, width: 52.5 } },
    { models: ['Squighog Boy'], size: { alternatives: [{ diameter: 75 }, { length: 90, width: 52.5 }] } },
  ]
  const models = [vsModel('Nob on Smasha Squig', 1, 2), vsModel('Squighog Boy', 3, 6)]

  expect(read({ bases, models }, [], 8)).toEqual([
    [2, '90×52.5mm oval', 'Nob on Smasha Squig ×2'],
    [6, '75mm or 90×52.5mm oval', 'Squighog Boy ×6'],
  ])
})

it('counts a size every model shares however the unit splits', () => {
  const bases = [
    { models: ['Shadow Spectre'], size: { diameter: 25 } },
    { models: ['Shadow Spectre Exarch'], size: { diameter: 25 } },
  ]
  const models = [vsModel('Shadow Spectre', 4, 10), vsModel('Shadow Spectre Exarch', 0, 1)]

  expect(read({ bases, models }, [], 6)).toEqual([[6, '25mm', 'Shadow Spectre, Shadow Spectre Exarch']])
})

it('shows every size without counts where a model stands on no line', () => {
  const bases = [
    { models: ['Jakhal'], size: { diameter: 28.5 } },
    { models: ['Dishonoured'], size: { diameter: 40 } },
    { models: ['Lord'], size: { diameter: 50 } },
    { models: ['Beast'], size: { length: 75, width: 42 } },
  ]

  expect(read({ bases }, [kind('Jakhal', 8), kind('Jakhal Pack Leader', 1), kind('Dishonoured', 1)], 10)).toEqual([
    [null, '28.5mm', 'Jakhal ×8'],
    [null, '40mm', 'Dishonoured'],
    [null, '50mm', 'Lord'],
    [null, '75×42mm oval', 'Beast'],
  ])
})

it('shows the diameter a release gives a named flying base', () => {
  const bases = vsDataUnitSchema.shape.bases.parse([{ size: { flyingBase: 'large', diameter: 60 } }])

  expect(read({ bases }, [kind('Falcon', 1)], 1)).toEqual([[1, '60mm large flying base', null]])
})
