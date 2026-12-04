import { expect, it } from 'vitest'
import { datasheetFixture } from './datasheet.fixtures'
import { fixedAdvanceIn, unitMove, unitRange } from './unitReach'

const sheet = (move: string, ...weapons: { type: string; range: string; count?: number }[]) =>
  datasheetFixture({
    profiles: [
      { id: move, name: 'Model', type: 'Unit', values: [{ name: 'M', value: move }] },
      ...weapons.map(({ type, range, count }, index) => ({
        id: `${move}-${index}`,
        name: `Weapon ${index}`,
        type,
        ...(count === undefined ? {} : { count }),
        values: [{ name: 'Range', value: range }],
      })),
    ],
  })

it('limits movement by the slowest model in the attached unit', () => {
  expect(unitMove({ sheet: sheet('10"'), companions: [{ sheet: sheet('6"') }] })).toBe(6)
})

it('reads the longest ranged weapon the unit or its attachments carry', () => {
  const squad = sheet('6"', { type: 'Ranged Weapons', range: '24"' }, { type: 'Melee Weapons', range: 'Melee' })
  const leader = sheet('6"', { type: 'Ranged Weapons', range: '36"', count: 0 }, { type: 'Ranged Weapons', range: '18"' })
  expect(unitRange({ sheet: squad, companions: [{ sheet: leader }] })).toBe(24)
  expect(unitRange({ sheet: sheet('8"', { type: 'Melee Weapons', range: 'Melee' }) })).toBeNull()
})

it.each([
  [
    'Each time this model\'s unit Advances, do not make an Advance roll for it. Instead, until the end of the phase, add 6" to the Move characteristic of models in that unit. In addition, each time a model in that unit makes a Normal, Advance or Fall Back move, it can move horizontally through models.',
    { inches: 6, of: 'unit' },
  ],
  [
    "NECRONS model only. Each time the bearer's unit Advances, do not make an Advance roll for it. Instead, until the end of the phase, add 6\" to the Move characteristic of models in the bearer's unit.",
    { inches: 6, of: 'unit' },
  ],
  [
    'While this model is leading a unit, each time that unit Advances, do not make an Advance roll. Instead, until the end of the phase, add 6" to the Move characteristic of models in that unit',
    { inches: 6, of: 'unit' },
  ],
  [
    'Each time this model Advances, do not make an Advance roll for it. Instead, until the end of the phase, add 6" to the Move characteristic of this model.',
    { inches: 6, of: 'model' },
  ],
  [
    'Once per battle round, one unit from your Crusade army with this ability can use this ability when it is selected to Advance. If it does, do not make an Advance roll for that unit. Instead, until the end of the phase, add 12" to the Move characteristic of models in that unit.',
    null,
  ],
  [
    'In your Movement phase, when you select this unit to Advance, you can spend 1 Pain token to Empower this unit. While Empowered, each time this unit Advances, do not make an Advance roll. Instead, until the end of the phase, add 8" to the Move characteristic of models in this unit.',
    null,
  ],
])('reads a standing fixed Advance from %s', (words, expected) => {
  expect(fixedAdvanceIn(words)).toEqual(expected)
})
