import { describe, expect, it } from 'vitest'
import type { Army } from '../../../sides'
import { reserveGroups, reserveUnitLabel, reserveUnits } from './reservesModel'

const unit = (
  key: string,
  name: string,
  group: Army['units'][number]['group'],
  deepStrike = false,
  attachedTo?: string,
): Army['units'][number] => ({
  key,
  name,
  group,
  ...(attachedTo === undefined ? {} : { attachedTo }),
  points: 100,
  models: 1,
  alive: 1,
  destroyed: false,
  deployed: true,
  formation: 'battlefield',
  formationOptions: deepStrike ? ['deep-strike'] : [],
  damage: 0,
})

describe('reserve sections', () => {
  it('includes custom names when listing an attached passenger unit', () => {
    const army = [
      { ...unit('first', 'Intercessor Squad', 'battleline'), nickname: 'Alpha' },
      unit('second', 'Intercessor Squad', 'battleline'),
      { ...unit('captain', 'Captain', 'character', false, 'first'), nickname: 'Commander' },
    ]
    const [first] = reserveUnits(army)

    expect(reserveUnitLabel(army, first!)).toBe('Alpha · Intercessor Squad #1 with Commander · Captain')
  })

  it('distinguishes identical units and names the leader who embarks with one', () => {
    const army = [
      unit('first', 'Intercessor Squad', 'battleline'),
      unit('second', 'Intercessor Squad', 'battleline'),
      unit('captain', 'Captain', 'character', false, 'first'),
    ]

    expect(reserveUnits(army).map((entry) => reserveUnitLabel(army, entry))).toEqual([
      'Intercessor Squad #1 with Captain',
      'Intercessor Squad #2',
    ])
  })

  it('lists units where they start, held back first, with passengers under their transport', () => {
    const groups = reserveGroups([
      unit('tank', 'Tank', 'vehicle'),
      { ...unit('jumper', 'Jumper', 'infantry', true), formation: 'deep-strike' },
      { ...unit('ride', 'Ride', 'transport'), formation: 'strategic-reserves' },
      { ...unit('squad', 'Squad', 'battleline'), formation: 'embarked', embarkedIn: 'ride' },
    ])

    expect(
      groups.map(({ label, count, points, entries }) => [
        label,
        count,
        points,
        entries.map((entry) => [entry.unit.host.name, entry.aboard.map(({ host }) => host.name)]),
      ]),
    ).toEqual([
      ['Deep strike', 1, 100, [['Jumper', []]]],
      ['Strategic reserves', 2, 200, [['Ride', ['Squad']]]],
      ['Battlefield', 1, 100, [['Tank', []]]],
    ])
  })

  it('lists a character with the unit they joined', () => {
    const units = reserveUnits([
      unit('terminators', 'Deathshroud Terminators', 'infantry', true),
      unit('lord', 'Lord of Contagion', 'character', true, 'terminators'),
    ])

    expect(units.map(({ host, joined }) => [host.name, joined.map(({ name }) => name)])).toEqual([
      ['Deathshroud Terminators', ['Lord of Contagion']],
    ])
  })
})
