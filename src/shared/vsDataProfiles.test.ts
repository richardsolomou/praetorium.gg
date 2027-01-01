import { expect, it } from 'vitest'
import { vsDataDefinitions } from '../core/vsDataConstruction'
import { record, releaseOf } from '../core/vsRecord.fixtures'
import { vsWeaponLineProfile } from './vsCarrierProfiles'
import { vsProfilesIndex, vsUnitOf } from './vsDataProfiles'

const unit = 'test.squad'
const STATS = { movement: 6, toughness: 4, save: 3, wounds: 2, leadership: 6, objectiveControl: 2 }
const RIFLE = { range: 24, attacks: 2, skill: 3, strength: 4, armourPenetration: 0, damage: 1 }

function indexOf(
  definitions: Record<string, Record<string, { name: string; data: Record<string, unknown> }>>,
  datasheet = 'Squad',
  release = '1.15.0',
) {
  return vsProfilesIndex(
    vsDataDefinitions({
      ...releaseOf({
        unit: { [unit]: record('Squad', { faction: 'test', keywords: [], sizes: [5] }) },
        model: {
          [`${unit}.trooper`]: record('Trooper', { unit, min: 4, max: 4, wargear: {} }),
          [`${unit}.sergeant`]: record('Sergeant', { unit, min: 1, max: 1, wargear: {} }),
        },
        ...definitions,
        wargear: { [`${unit}.rifle`]: record('Rifle', {}), ...definitions.wargear },
      }),
      release,
    }),
    { entry: unit },
    null,
    ['Rapid Fire', 'Assault'],
    () => datasheet,
  )
}

const CRUCIBLE = 'Squad [Crucible]'
const crucibleIndex = () => indexOf({ 'unit-profile': { [unit]: record('Squad', { unit, ...STATS }) } }, CRUCIBLE)

it('gives battles no unit for a Crucible datasheet', () => {
  expect(vsUnitOf(crucibleIndex(), 'book', 'entry')).toBeUndefined()
})

it('uses the unit classification when the mapped datasheet is renamed', () => {
  const definitions = { 'unit-profile': { [unit]: record('Squad', { unit, ...STATS }) } }
  const ordinary = indexOf(definitions, 'Squad [Legends]', '1.16.0')
  const crucible = indexOf(
    { ...definitions, unit: { [unit]: record('Squad', { faction: 'test', keywords: [], sizes: [5], crucible: true }) } },
    'Squad',
    '1.16.0',
  )
  expect([vsUnitOf(ordinary, 'book', 'entry'), vsUnitOf(crucible, 'book', 'entry')]).toEqual([unit, undefined])
})

it('keeps an offline download saved before battles were gated apart giving no unit for one', () => {
  const { battleFromDatasheet: _gate, ...rest } = crucibleIndex()
  expect(vsUnitOf({ ...rest, agreeing: { entry: true } }, 'book', 'entry')).toBeUndefined()
})

it('spells a weapon keyword as the rules version’s glossary names its ability', () => {
  const index = indexOf({
    'weapon-profile': { [`${unit}.rifle`]: record('Rifle', { unit, wargear: `${unit}.rifle`, ...RIFLE, keywords: ['RAPID FIRE 1'] }) },
  })
  expect(index.lines[unit]!.weapons[0]!.values.keywords).toBe('Rapid Fire 1')
})

it.each([
  ['types', { onlyAgainst: ['MONSTER', 'VEHICLE'] }, { onlyAgainst: ['MONSTER', 'VEHICLE'] }],
  ['records a gap for', { gaps: [{ field: 'onlyAgainst', reason: 'no-source' }] }, { unknownTargets: true }],
])('keeps on a weapon line the targets VS Data %s', (_, data, line) => {
  const index = indexOf({
    'weapon-profile': { [`${unit}.rifle`]: record('Rifle - Hunter', { unit, wargear: `${unit}.rifle`, ...RIFLE, ...data }) },
  })
  expect(index.lines[unit]!.weapons[0]).toMatchObject(line)
})

it('reads no skill from a 7, which no hit roll makes', () => {
  const index = indexOf({
    'weapon-profile': { [`${unit}.rifle`]: record('Rifle', { unit, wargear: `${unit}.rifle`, ...RIFLE, skill: 7 }) },
  })
  expect(index.lines[unit]!.weapons[0]!.values['ballistic-skill']).toBeUndefined()
})

it.each([
  ['Leader’s rifle', 'Rifle'],
  ['Rifle', undefined],
])('prints a weapon profile named %s with the Rifle’s name as %s, which its loadout row finds it by', (name, equipmentName) => {
  const index = indexOf({ 'weapon-profile': { [`${unit}.rifle`]: record(name, { unit, wargear: `${unit}.rifle`, ...RIFLE }) } })
  const profile = vsWeaponLineProfile(index.lines[unit]!.weapons[0]!)
  expect([profile.name, profile.equipmentName]).toEqual([name, equipmentName])
})
