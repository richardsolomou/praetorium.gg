import { expect, it } from 'vitest'
import { profileKeywords } from './datasheet'

const served = new Set([
  'weapon-ability:anti',
  'weapon-ability:sustained-hits',
  'weapon-ability:lethal-hits',
  'weapon-ability:melta',
  'core-ability:deadly-demise',
  'core-ability:scouts',
  'weapon-ability:devastating-wounds',
])
const has = (key: string) => served.has(key)

it('reads each printed weapon keyword as the VS Data ability it is, whatever value or qualifier it prints', () =>
  expect(profileKeywords('Anti-Infantry 3+, Sustained Hits D3, Lethal Hits: non-VEHICLE, MELTA 2, Deadly Demise D6+2', has)).toEqual([
    { key: 'weapon-ability:anti', label: 'Anti-Infantry 3+' },
    { key: 'weapon-ability:sustained-hits', label: 'Sustained Hits D3' },
    { key: 'weapon-ability:lethal-hits', label: 'Lethal Hits: non-VEHICLE' },
    { key: 'weapon-ability:melta', label: 'MELTA 2' },
    { key: 'core-ability:deadly-demise', label: 'Deadly Demise D6+2' },
  ]))

it('reads a distance a keyword prints in inches, and a value before a qualifier, as the ability itself', () =>
  expect(profileKeywords('Scouts 6", Sustained Hits D3: MONSTER, Devastating Wounds : VEHICLE', has).map(({ key }) => key)).toEqual([
    'core-ability:scouts',
    'weapon-ability:sustained-hits',
    'weapon-ability:devastating-wounds',
  ]))

it('keeps a keyword VS Data has no ability for by its label alone', () =>
  expect(profileKeywords('Hazardous', has)).toEqual([{ key: null, label: 'Hazardous' }]))
