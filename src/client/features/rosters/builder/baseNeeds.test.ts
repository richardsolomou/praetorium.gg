import { expect, it } from 'vitest'
import { vsDataUnitSchema, type VsDataUnit } from '../../../../shared/vsData'
import { baseLabel, baseNeeds, type BaseNeed } from './baseNeeds'
import type { LoadoutChoice, LoadoutModel } from './loadoutModel'

// Bases as VS Data's release records them for each unit.
const kind = (name: string, models: number, rows: LoadoutModel['rows'] = []): LoadoutModel => ({
  name,
  fixed: [],
  members: [{ id: name, choiceKey: null, baseCount: models }],
  rows,
})
const taken = (key: string, id: string, count: number) =>
  ({ key, options: [{ id, name: id, points: 0, count, min: 0, max: 1 }] }) as unknown as LoadoutChoice

/** Each row as the card reads it: how many, the sizes, and whose. */
const read = (bases: VsDataUnit['bases'], models: LoadoutModel[], choices: LoadoutChoice[] = [], size = 0) =>
  baseNeeds(bases, { models, choices, size: { models: size } })?.map((need: BaseNeed) => [
    need.count,
    need.sizes.map((each) => Object.values(baseLabel(each)).filter(Boolean).join(' ')).join(' or '),
    need.who,
  ])

it('gives the models holding wargear its base and everyone else the unit’s own', () => {
  const bases = [
    { size: { size: { diameter: 25 }, withWargear: [{ wargear: ['Transuranic arquebus'], size: { length: 60, width: 35.5 } }] } },
  ]
  const rangers = kind('Skitarii Ranger', 9, [{ name: 'Transuranic arquebus', choiceKey: 'special', optionId: 'arquebus' }])

  expect(read(bases, [rangers, kind('Skitarii Ranger Alpha', 1)], [taken('special', 'arquebus', 1)])).toEqual([
    [9, '25mm', 'Everyone else'],
    [1, '60×35.5mm oval', 'Transuranic arquebus'],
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

  expect(read(bases, models)).toEqual([
    [9, '28.5mm', 'Jakhal ×8, Jakhal Pack Leader'],
    [1, '40mm', 'Dishonoured'],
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

  expect(read(bases, models)).toEqual([
    [1, '32mm small flying base', 'Beastmaster'],
    [3, '40mm', 'Clawed Fiends, Khymerae ×2'],
  ])
})

it('gives the last named model the rest where the loadout tells no models apart', () => {
  const bases = [
    { models: ['Nob on Smasha Squig'], size: { length: 90, width: 52.5 } },
    { models: ['Squighog Boy'], size: { alternatives: [{ diameter: 75 }, { length: 90, width: 52.5 }] } },
  ]

  expect(read(bases, [], [], 6)).toEqual([
    [1, '90×52.5mm oval', 'Nob on Smasha Squig'],
    [5, '75mm or 90×52.5mm oval', 'Squighog Boy'],
  ])
})

it('shows the diameter a release gives a named flying base', () => {
  const bases = vsDataUnitSchema.shape.bases.parse([{ size: { flyingBase: 'large', diameter: 60 } }])

  expect(read(bases, [kind('Falcon', 1)])).toEqual([[1, '60mm large flying base', null]])
})
