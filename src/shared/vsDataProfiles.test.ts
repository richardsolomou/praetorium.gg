import { expect, it } from 'vitest'
import { vsDataDefinitions } from '../core/vsDataConstruction'
import { bookOf } from '../server/catalogue.fixtures'
import { datasheetIn } from './catalogue'
import { type PrintedProfile, vsProfilesIndex, vsStatLineModelsOf, vsStatLinesOf, vsUnitOf } from './vsDataProfiles'

const unit = 'test.squad'
const record = (name: string, data: Record<string, unknown>) => ({ name, data })
const STATS = { movement: 6, toughness: 4, save: 3, wounds: 2, leadership: 6, objectiveControl: 2 }
const RIFLE = { range: 24, attacks: 2, skill: 3, strength: 4, armourPenetration: 0, damage: 1 }

function indexOf(definitions: Record<string, Record<string, { name: string; data: Record<string, unknown> }>>, datasheet = 'Squad') {
  return vsProfilesIndex(
    vsDataDefinitions({
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        unit: { [unit]: record('Squad', { faction: 'test', keywords: [], sizes: [5] }) },
        model: {
          [`${unit}.trooper`]: record('Trooper', { unit, min: 4, max: 4, wargear: {} }),
          [`${unit}.sergeant`]: record('Sergeant', { unit, min: 1, max: 1, wargear: {} }),
        },
        ...definitions,
        wargear: { [`${unit}.rifle`]: record('Rifle', {}), ...definitions.wargear },
      },
    }),
    { entry: unit },
    null,
    ['Rapid Fire', 'Assault'],
    () => datasheet,
  )
}

const printed = (name: string, type: string, values: PrintedProfile['values'] = {}): PrintedProfile => ({ name, type, values })

it('reads each mode of a weapon by its wargear and mode, as a datasheet prints them', () => {
  const index = indexOf({
    'weapon-profile': {
      [`${unit}.standard`]: record('Standard', { unit, wargear: `${unit}.rifle`, ...RIFLE }),
      [`${unit}.overcharge`]: record('Overcharge', { unit, wargear: `${unit}.rifle`, ...RIFLE, strength: 7 }),
    },
  })
  expect(vsStatLinesOf(index, 'book', 'entry', 'Squad', [printed('➤ Rifle - overcharge', 'Ranged Weapons')])[0]?.strength).toBe('7')
})

it('reads a profile the catalogue names apart from VS Data: by article, mode spelling, Hunter mode, phase mode, or part of the datasheet’s name', () => {
  const melee = { ...RIFLE, range: 'melee' }
  const index = indexOf(
    {
      'unit-profile': { [unit]: record('Ynnari Squad', { unit, ...STATS, toughness: 9 }) },
      wargear: {
        [`${unit}.axe`]: record('The Axe', {}),
        [`${unit}.fist`]: record('Fist', {}),
        [`${unit}.gauntlets`]: record('Gauntlets', {}),
        [`${unit}.pistol`]: record('Pistol', {}),
      },
      'weapon-profile': {
        [`${unit}.axe`]: record('The Axe', { unit, wargear: `${unit}.axe`, ...melee, strength: 1 }),
        [`${unit}.fist`]: record('Fist', { unit, wargear: `${unit}.fist`, ...melee, strength: 2 }),
        [`${unit}.fist-hunter`]: record('Fist', { unit, wargear: `${unit}.fist`, ...melee, strength: 3, onlyAgainst: ['VEHICLE'] }),
        [`${unit}.ranged`]: record('Ranged', { unit, wargear: `${unit}.gauntlets`, ...RIFLE, strength: 4 }),
        [`${unit}.close`]: record('Close Quarters', { unit, wargear: `${unit}.gauntlets`, ...RIFLE, strength: 5 }),
        [`${unit}.standard`]: record('Standard', { unit, wargear: `${unit}.rifle`, ...RIFLE }),
        [`${unit}.overcharge`]: record('Overcharge', { unit, wargear: `${unit}.rifle`, ...RIFLE, strength: 6 }),
        [`${unit}.supercharge`]: record('Supercharge', { unit, wargear: `${unit}.pistol`, ...RIFLE, strength: 7 }),
      },
    },
    'Ynnari Squad',
  )
  const lines = vsStatLinesOf(index, 'book', 'entry', 'Ynnari Squad', [
    printed('The Axe', 'Melee Weapons'),
    printed('➤ Fist - Standard', 'Melee Weapons'),
    printed('➤ Fist - Hunter: Vehicle', 'Melee Weapons'),
    printed('➤ Gauntlets', 'Ranged Weapons'),
    printed('➤ Rifle - overcharged', 'Ranged Weapons'),
    printed('➤ Pistol (Supercharge)', 'Ranged Weapons'),
    printed('Squad', 'Unit'),
  ])
  expect(lines.map((line) => line?.strength ?? line?.toughness)).toEqual(['1', '2', '3', '4', '6', '7', '9'])
})

it('gives a weapon whose wargear name reads as nothing no bare phase name, so another line keeps its exact join', () => {
  const index = indexOf({
    wargear: { [`${unit}.upgrade`]: record('Upgrade', {}), [`${unit}.gun`]: record('Gun', {}) },
    'weapon-profile': {
      [`${unit}.blast`]: record('Blast', { unit, wargear: `${unit}.upgrade`, ...RIFLE, strength: 5 }),
      [`${unit}.ranged`]: record('Ranged', { unit, wargear: `${unit}.gun`, ...RIFLE, strength: 8 }),
    },
  })
  expect(vsStatLinesOf(index, 'book', 'entry', 'Squad', [printed('Ranged', 'Ranged Weapons')])[0]?.strength).toBe('8')
})

it('leaves to the catalogue a profile an alias gives two lines, or a line another profile reads', () => {
  const melee = { ...RIFLE, range: 'melee' }
  const index = indexOf(
    {
      'unit-profile': { [unit]: record('Ynnari Squad', { unit, ...STATS }) },
      wargear: { [`${unit}.axe`]: record('The Axe', {}), [`${unit}.great-axe`]: record('The Axe', {}) },
      'weapon-profile': {
        [`${unit}.axe`]: record('The Axe', { unit, wargear: `${unit}.axe`, ...melee, strength: 1 }),
        [`${unit}.great-axe`]: record('The Axe', { unit, wargear: `${unit}.great-axe`, ...melee, strength: 2 }),
      },
    },
    'Ynnari Squad',
  )
  expect(
    vsStatLinesOf(index, 'book', 'entry', 'Ynnari Squad', [
      printed('The Axe', 'Melee Weapons'),
      printed('Squad', 'Unit'),
      printed('Ynnari', 'Unit'),
    ]),
  ).toEqual([null, null, null])
})

const CRUCIBLE = 'Squad [Crucible]'
const crucibleIndex = () =>
  indexOf(
    {
      'unit-profile': { [unit]: record('Squad', { unit, ...STATS }) },
      'weapon-profile': { [`${unit}.rifle`]: record('Rifle', { unit, wargear: `${unit}.rifle`, ...RIFLE, keywords: ['ASSAULT'] }) },
    },
    CRUCIBLE,
  )
const crucibleProfiles = (strength: string) => [
  printed('Squad', 'Unit', { movement: '6"', toughness: '4', save: '3+', wounds: '2', leadership: '6+', 'objective-control': '2' }),
  printed('Rifle', 'Ranged Weapons', {
    range: '24"',
    attacks: '2',
    'ballistic-skill': '3+',
    strength,
    'armour-penetration': '0',
    damage: '1',
    keywords: 'assault',
  }),
]

it('prints a Crucible datasheet’s VS Data lines where every value agrees with the catalogue’s', () => {
  expect(vsStatLinesOf(crucibleIndex(), 'book', 'entry', CRUCIBLE, crucibleProfiles('4'))[1]?.keywords).toBe('Assault')
})

it('prints a Crucible datasheet’s VS Data lines where a catalogue value differs, as a matched-play one does', () => {
  expect(vsStatLinesOf(crucibleIndex(), 'book', 'entry', CRUCIBLE, crucibleProfiles('5'))[1]?.strength).toBe('4')
})

it('reads a Crucible datasheet’s lines only beside its printed profiles', () => {
  expect(vsUnitOf(crucibleIndex(), 'book', 'entry')).toBeUndefined()
})

it('keeps an offline download saved before battles were gated apart reading Crucible lines as it did', () => {
  const { battleFromDatasheet: _gate, ...rest } = crucibleIndex()
  const saved = { ...rest, agreeing: { entry: true as const } }
  expect({
    unit: vsUnitOf(saved, 'book', 'entry'),
    lines: vsStatLinesOf(saved, 'book', 'entry', CRUCIBLE, crucibleProfiles('5')),
  }).toEqual({ unit: undefined, lines: [null, null] })
})

it('keeps the catalogue’s lines, for print and battle, on a Chaos Daemons unit whose gods’ weapons VS Data collapses', () => {
  const champion = 'chaos-daemons.immortal-champion'
  const index = vsProfilesIndex(
    vsDataDefinitions({
      release: 'test',
      rulesVersion: { edition: '11th', update: 'MFM 1.6' },
      unavailable: [],
      points: [],
      definitions: {
        unit: { [champion]: record('Immortal Champion', { faction: 'chaos-daemons', keywords: [], sizes: [1] }) },
        wargear: { [`${champion}.infernal-cannon`]: record('Infernal cannon', {}) },
        'weapon-profile': {
          [`${champion}.infernal-cannon`]: record('Infernal cannon', { unit: champion, wargear: `${champion}.infernal-cannon`, ...RIFLE }),
        },
      },
    }),
    { entry: champion },
    null,
    [],
    () => 'Immortal Champion [Crucible]',
  )
  expect([
    vsStatLinesOf(index, 'book', 'entry', 'Immortal Champion [Crucible]', [printed('Infernal cannon', 'Ranged Weapons')]),
    vsUnitOf(index, 'book', 'entry'),
  ]).toEqual([[null], undefined])
})

it('keeps the catalogue’s lines where it prints two models apart that one VS Data line describes', () => {
  const index = indexOf({ 'unit-profile': { [unit]: record('Squad', { unit, ...STATS }) } })
  const lines = vsStatLinesOf(index, 'book', 'entry', 'Squad', [
    printed('Trooper', 'Unit', { wounds: '2' }),
    printed('Trooper w/ storm shield', 'Unit', { wounds: '3' }),
  ])
  expect(lines).toEqual([null, null])
})

it('leaves a profile naming none of the unit’s models to the catalogue', () => {
  const index = indexOf({ 'unit-profile': { [unit]: record('Squad', { unit, ...STATS }) } })
  expect(vsStatLinesOf(index, 'book', 'entry', 'Squad', [printed('Pilot', 'Unit')])).toEqual([null])
})

it('spells a weapon keyword as the rules version’s glossary names its ability', () => {
  const index = indexOf({
    'weapon-profile': { [`${unit}.rifle`]: record('Rifle', { unit, wargear: `${unit}.rifle`, ...RIFLE, keywords: ['RAPID FIRE 1'] }) },
  })
  expect(vsStatLinesOf(index, 'book', 'entry', 'Squad', [printed('Rifle', 'Ranged Weapons')])[0]?.keywords).toBe('Rapid Fire 1')
})

it('reads no skill from a 7, which no hit roll makes', () => {
  const index = indexOf({
    'weapon-profile': { [`${unit}.rifle`]: record('Rifle', { unit, wargear: `${unit}.rifle`, ...RIFLE, skill: 7 }) },
  })
  expect(vsStatLinesOf(index, 'book', 'entry', 'Squad', [printed('Rifle', 'Ranged Weapons')])[0]?.['ballistic-skill']).toBeUndefined()
})

it('prints VS Data’s values on the datasheet in place of the catalogue’s', () => {
  const book = bookOf({
    selectionEntries: [
      {
        id: 'entry',
        name: 'Squad',
        type: 'unit',
        profiles: [
          {
            id: 'rifle-profile',
            name: 'Rifle',
            typeName: 'Ranged Weapons',
            characteristics: [
              { name: 'Range', $text: '24"' },
              { name: 'S', $text: '4' },
            ],
          },
        ],
      },
    ],
  })
  const vsProfiles = indexOf({
    'weapon-profile': { [`${unit}.rifle`]: record('Rifle', { unit, wargear: `${unit}.rifle`, ...RIFLE, strength: 5 }) },
  })
  const values = datasheetIn({ ...book, vsProfiles }, 'cat', 'entry')!.profiles[0]!.values
  expect(values).toEqual([
    { name: 'Range', value: '24"' },
    { name: 'S', value: '5' },
  ])
})

it('explains a keyword VS Data prints on a weapon by its ability, where the catalogue links it no rule', () => {
  const book = bookOf({
    selectionEntries: [
      {
        id: 'entry',
        name: 'Squad',
        type: 'unit',
        profiles: [
          { id: 'rifle-profile', name: 'Rifle', typeName: 'Ranged Weapons', characteristics: [{ name: 'Keywords', $text: 'Pistol' }] },
        ],
      },
    ],
  })
  const vsProfiles = indexOf({
    'weapon-profile': {
      [`${unit}.rifle`]: record('Rifle', { unit, wargear: `${unit}.rifle`, ...RIFLE, keywords: ['CLOSE-QUARTERS'] }),
    },
  })
  const sheet = datasheetIn({ ...book, vsProfiles, keywords: ['CLOSE-QUARTERS'] }, 'cat', 'entry')!
  expect(sheet.keywordRules).toEqual([{ name: 'CLOSE-QUARTERS', description: '' }])
})

const SQUAD = { movement: '6"', toughness: '4', save: '3+', wounds: '2', leadership: '6+', 'objective-control': '2' } as const

// A Move VS Data states as none, which Threats and grades would read as 0", leaves the profile the catalogue's, and its
// models and save with it.
it('hands nothing from a line the readers can’t take, its save neither', () => {
  const index = indexOf({ 'unit-profile': { [unit]: record('Squad', { unit, ...STATS, movement: null }) } })
  const profiles = [printed('Squad', 'Unit', SQUAD)]
  expect([
    vsStatLinesOf(index, 'book', 'entry', 'Squad', profiles)[0],
    vsStatLineModelsOf(index, 'book', 'entry', 'Squad', profiles)[0],
  ]).toEqual([null, null])
})

// Combat refuses an ability it can't parse wherever it's printed, so a VS Data line holding one never stands in.
it('keeps the catalogue’s weapon where combat would refuse an ability of VS Data’s', () => {
  const index = indexOf({
    'weapon-profile': { [`${unit}.rifle`]: record('Rifle', { unit, wargear: `${unit}.rifle`, ...RIFLE, keywords: ['UNHEARD OF'] }) },
  })
  expect(
    vsStatLinesOf(index, 'book', 'entry', 'Squad', [
      printed('Rifle', 'Ranged Weapons', {
        range: '24"',
        attacks: '2',
        'ballistic-skill': '3+',
        strength: '4',
        'armour-penetration': '0',
        damage: '1',
        keywords: 'Unheard Of',
      }),
    ])[0],
  ).toBeNull()
})
