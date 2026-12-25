import { expect, it } from 'vitest'
import { woundsOf } from '../shared/catalogue'

const profile = (type: string, ...wounds: string[]) => ({ type, values: wounds.map((value) => ({ name: 'W', value })) })

it.each([
  ['read off the unit profile', [profile('Unit', '12')], 12],
  ['read whatever case the book writes the profile type in', [{ type: 'unit', values: [{ name: 'Wounds', value: '4' }] }], 4],
  ['read whatever the book pads the characteristic name with', [{ type: 'Unit', values: [{ name: ' W ', value: '3' }] }], 3],
  ['read past profiles that give their model no wounds', [profile('Unit', '3'), profile('Unit', '0'), profile('Unit', '-')], 3],
  ['the number several kinds of model agree on', [profile('Unit', '3'), profile('Unit', '3')], 3],
  ['unknown when the kinds of model disagree, as a sergeant and his squad', [profile('Unit', '4'), profile('Unit', '3')], null],
  ['unknown when nothing states it', [{ type: 'Unit', values: [{ name: 'T', value: '5' }] }], null],
  ['never read off a weapon profile that carries the same letter', [profile('Ranged Weapons', '2'), profile('Unit', '6')], 6],
])('the wounds one model of a datasheet takes are %s', (_case, profiles, wounds) => {
  expect(woundsOf(profiles)).toBe(wounds)
})
