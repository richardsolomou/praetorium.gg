import { expect, test } from 'vitest'
import { ALONE, fieldedUnits, fieldsLoadout, parseUnitLike, unitLikeText, type UnitLike } from './fieldedUnits'

const built = (models: number, wargear: Record<string, number> = {}, enhancements: string[] = []) => ({
  size: { models },
  wargear: Object.entries(wargear).map(([name, count]) => ({ name, count })),
  enhancements,
  upgrades: [],
})
// A lord leading destroyers, a lone lord with an Enhancement, and two immortal squads, one with tesla carbines.
const picks = [
  { entryId: 'lord', attachedTo: 1 },
  { entryId: 'destroyers' },
  { entryId: 'lord' },
  { entryId: 'immortals' },
  { entryId: 'immortals' },
]
const units = [built(1), built(6), built(1, {}, ['Dread Majesty']), built(5, { 'Gauss blaster': 5 }), built(10, { 'Tesla Carbine': 10 })]
const fielded = fieldedUnits(picks, (position) => units[position])
const fields = (like: UnitLike) => fieldsLoadout({ unit: { in: [unitLikeText(like)], out: [] } }, fielded)

test('a unit like this reads back from its address form', () => {
  const like = {
    entryId: 'immortals',
    models: 10,
    wargear: { 'tesla-carbine': 5 },
    enhancements: ['dread-majesty'],
    with: ALONE,
    copies: 2,
  }
  expect(parseUnitLike(unitLikeText(like))).toEqual(like)
})

test('more of a wargear piece than asked for still fits', () => {
  expect(fields({ entryId: 'immortals', wargear: { 'tesla-carbine': 5 }, enhancements: [] })).toBe(true)
})

test('one unit must fit every part, not one unit each', () => {
  expect(fields({ entryId: 'immortals', models: 5, wargear: { 'tesla-carbine': 5 }, enhancements: [] })).toBe(false)
})

test('the lord with an Enhancement is not the one leading destroyers', () => {
  expect(fields({ entryId: 'lord', enhancements: ['dread-majesty'], with: 'destroyers', wargear: {} })).toBe(false)
})

test('the unit joined to it must carry what is asked of it', () => {
  expect(
    fields({ entryId: 'lord', wargear: {}, enhancements: [], with: 'destroyers', partner: { models: 3, wargear: {}, enhancements: [] } }),
  ).toBe(false)
})

test('copies counts exactly the units that fit the rest of the loadout', () => {
  expect(fields({ entryId: 'immortals', models: 10, wargear: {}, enhancements: [], copies: 2 })).toBe(false)
})

test('a loadout finds a unit, and the unit it joined, under any entry ID their book names them by', () => {
  const listedAs = { 'old-lord': 'lord', 'old-destroyers': 'destroyers' }
  const leading = { entryId: 'old-lord', wargear: {}, enhancements: [], with: 'old-destroyers' }
  const asked = (like: UnitLike) => fieldsLoadout({ unit: { in: [unitLikeText(like)], out: [] } }, fielded, listedAs)
  expect([asked(leading), asked({ ...leading, with: 'immortals' }), fields(leading)]).toEqual([true, false, false])
})
