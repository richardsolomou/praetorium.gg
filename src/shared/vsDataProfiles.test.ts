import { expect, it } from 'vitest'
import { vsDataDefinitions } from '../core/vsDataConstruction'
import { reachesWeapon } from '../core/combatRules'
import { record, releaseOf } from '../core/vsRecord.fixtures'
import { vsDataFiring, vsWeaponLineProfile } from './vsCarrierProfiles'
import { vsProfilesIndex, vsUnitOf } from './vsDataProfiles'

const unit = 'test.squad'
const STATS = { movement: 6, toughness: 4, save: 3, wounds: 2, leadership: 6, objectiveControl: 2 }
const RIFLE = { range: 24, attacks: 2, skill: 3, strength: 4, armourPenetration: 0, damage: 1 }

function indexOf(
  definitions: Record<string, Record<string, { name: string; data: Record<string, unknown> }>>,
  datasheet = 'Squad',
  release = '1.15.0',
  entry = 'entry',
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
    { [entry]: unit },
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

it('reads a matched-play record under a datasheet label that says Legends', () => {
  const ordinary = indexOf({ 'unit-profile': { [unit]: record('Squad', { unit, ...STATS }) } }, 'Squad [Legends]', '1.16.0')
  expect(vsUnitOf(ordinary, 'book', 'entry')).toBe(unit)
})

it('keeps a Crucible record on the printed profiles after the mapped datasheet is renamed', () => {
  const crucible = indexOf(
    {
      'unit-profile': { [unit]: record('Squad', { unit, ...STATS }) },
      unit: { [unit]: record('Squad', { faction: 'test', keywords: [], sizes: [5], crucible: true }) },
    },
    'Squad',
    '1.16.0',
  )
  expect(vsUnitOf(crucible, 'book', 'entry')).toBeUndefined()
})

it('does not join the bare Damned Legionnaires Legends alias to its matched-play record', () => {
  const entry = 'de04-7058-de9d-d8b8'
  const index = indexOf({ 'unit-profile': { [unit]: record('Squad', { unit, ...STATS }) } }, 'Renamed', '1.16.0', entry)
  expect(index.units[entry]).toBeUndefined()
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

it('fields distinct current profiles with the same Hunter label and leaves out a recorded target gap', () => {
  const wargear = `${unit}.rifle`
  const profile = { unit, wargear, ...RIFLE }
  const index = indexOf(
    {
      'weapon-profile': {
        first: record('Rifle - Hunter', profile),
        second: record('Rifle - Hunter', profile),
        gap: record('Rifle - Hunter', { ...profile, gaps: [{ field: 'onlyAgainst', reason: 'no-source' }] }),
      },
    },
    'Squad',
    '1.19.0',
  )
  const fired = vsDataFiring(index, 'book', 'entry', [
    { name: 'Trooper', models: 1, weapons: [{ name: 'Rifle', count: 1, wargear: [wargear] }] },
  ])
  expect(fired.weapons).toMatchObject([
    { id: 'first', unrestrictedTargets: true },
    { id: 'second', unrestrictedTargets: true },
  ])
  expect(fired.carriers[0]?.weapons[0]?.profileIds).toEqual(['first', 'second'])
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

it('gives the plain and Hunter modes the same owner and keeps a mode selector exact', () => {
  const wargear = `${unit}.rifle`
  const lines = indexOf({
    'weapon-profile': {
      plain: record('Rifle', { unit, wargear, ...RIFLE }),
      hunter: record('Hunter', { unit, wargear, ...RIFLE }),
    },
  }).lines[unit]!.weapons.map((line) => vsWeaponLineProfile(line))
  const reaches = (weapon: string) =>
    lines.filter((line) => reachesWeapon({ role: 'attacker', phases: ['ranged'], weapon }, line)).map((line) => line.id)
  expect(lines.map(({ equipmentName }) => equipmentName)).toEqual(['Rifle', 'Rifle'])
  expect(new Set(reaches('Rifle'))).toEqual(new Set(['plain', 'hunter']))
  expect(reaches('Rifle - Hunter')).toEqual(['hunter'])
})
