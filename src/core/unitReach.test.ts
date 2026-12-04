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

// Invented wordings in the shape the catalogue prints a fixed Advance; the real rules are read in the fixture tests.
const fixed = (subject: string, inches: number, rest = '') =>
  `${subject} Advances, do not make an Advance roll for it. Instead, until the end of the phase, add ${inches}" to the Move characteristic of models in that unit.${rest}`

it.each([
  [fixed("Each time this model's unit", 4, ' It also hums.'), { inches: 4, of: 'unit' }],
  [`ROBOTS model only. ${fixed("Each time the bearer's unit", 5)}`, { inches: 5, of: 'unit' }],
  [fixed('While this model is leading a unit, each time that unit', 7), { inches: 7, of: 'unit', leading: true }],
  [
    'Each time this model Advances, do not make an Advance roll. Instead, until the end of the phase, add 9" to the Move characteristic of this model.',
    { inches: 9, of: 'model' },
  ],
  [
    `Once per battle round, when this unit is selected to Advance, you can use this ability. ${fixed('If it does, each time this unit', 10)}`,
    null,
  ],
  [`When you spend a token, this unit is charged. While charged, ${fixed('each time this unit', 8)}`, null],
])('reads a standing fixed Advance from %s', (words, expected) => {
  expect(fixedAdvanceIn(words)).toEqual(expected)
})
