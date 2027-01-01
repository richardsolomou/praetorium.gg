import { expect, it } from 'vitest'
import { datasheetFixture } from '../core/datasheet.fixtures'
import { withWeaponUpgrade } from './weaponUpgrade'

const RIFLE = 'cadre.accelerator'
const loaded = {
  vsRoster: {
    construction: { release: '1.16.0' },
    facts: {
      [`ability:${RIFLE}`]: {
        weaponUpgrade: { weapon: 'Plasma Rifle', add: { attacks: 1, strength: 2, 'armour-penetration': -1, damage: 1 } },
      },
    },
    abilities: { names: { [RIFLE]: 'Plasma Accelerator Rifle' }, records: {} },
  },
} as never
const values = [
  { name: 'Range', value: '18"' },
  { name: 'A', value: '1' },
  { name: 'BS', value: '3+' },
  { name: 'S', value: '8' },
  { name: 'AP', value: '-3' },
  { name: 'D', value: '3' },
]
/** A lone Commander's sheet and carriers, holding so many plasma rifles beside its burst cannon. */
const commander = (rifles: number) => {
  const weapon = (id: string, name: string, count: number) => ({ id, name, type: 'Ranged Weapons', count, values })
  const held = (name: string, count: number, id: string) => ({ name, count, profileIds: [id], wargear: [id.slice(3)] })
  return {
    sheet: datasheetFixture({
      profiles: [...(rifles ? [weapon('vs:rifle', 'Plasma rifle', rifles)] : []), weapon('vs:burst', 'Burst cannon', 1)],
    }),
    carriers: [
      {
        name: 'Commander',
        models: 1,
        weapons: [...(rifles ? [held('Plasma rifle', rifles, 'vs:rifle')] : []), held('Burst cannon', 1, 'vs:burst')],
      },
    ],
  }
}
const rows = ({ sheet, carriers }: ReturnType<typeof commander>) => ({
  lines: sheet.profiles.map(({ name, count, values: row }) => [count, name, row.map(({ value }) => value).join(' ')]),
  fires: carriers[0]!.weapons.map(({ count, profileIds }) => [count, ...profileIds]),
})
const improved = '18" 2 3+ 10 -4 4'
const printed = '18" 1 3+ 8 -3 3'

it('improves one of two copies and leaves the other as printed', () => {
  const upgraded = withWeaponUpgrade(loaded, RIFLE, commander(2))
  expect(rows(upgraded)).toEqual({
    lines: [
      [1, 'Plasma Accelerator Rifle (Plasma rifle)', improved],
      [1, 'Plasma rifle', printed],
      [1, 'Burst cannon', printed],
    ],
    fires: [
      [1, `vs:rifle|upgraded:${RIFLE}`],
      [1, 'vs:rifle'],
      [1, 'vs:burst'],
    ],
  })
  expect(upgraded.sheet.profiles[0]!.values[3]).toEqual({
    name: 'S',
    value: '10',
    baseValue: '8',
    modifiers: ['Plasma Accelerator Rifle'],
  })
})

it('puts the improved line in place of an only copy', () => {
  expect(rows(withWeaponUpgrade(loaded, RIFLE, commander(1))).lines.map(([, name]) => name)).toEqual([
    'Plasma Accelerator Rifle (Plasma rifle)',
    'Burst cannon',
  ])
})

it('changes nothing for a bearer without the weapon', () => {
  const armed = commander(0)
  expect(withWeaponUpgrade(loaded, RIFLE, armed)).toBe(armed)
})

it('upgrades the recorded wargear after its name changes with a namesake beside it', () => {
  const armed = commander(1)
  armed.carriers[0]!.weapons[0]!.name = 'Renamed weapon'
  armed.carriers[0]!.weapons[1]!.name = 'Plasma rifle'
  const linked = {
    vsRoster: {
      construction: { release: '1.17.0' },
      facts: { [`ability:${RIFLE}`]: { weaponUpgrade: { weapon: 'Plasma Rifle', wargear: ['rifle'], add: { strength: 2 } } } },
    },
  } as never
  expect(rows(withWeaponUpgrade(linked, RIFLE, armed)).fires).toEqual([
    [1, `vs:rifle|upgraded:${RIFLE}`],
    [1, 'vs:burst'],
  ])
})
