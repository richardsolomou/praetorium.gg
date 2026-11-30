import { expect, it } from 'vitest'
import { vsSpelling } from './wargearSpellings'

it('reads a Dreadnought fist as the Dreadnought combat weapon a unit’s VS Data wargear names instead', () => {
  expect(vsSpelling('Dreadnought fist', new Set(['dreadnought-combat-weapon', 'storm-bolter']))).toBe('dreadnought-combat-weapon')
})

it('keeps a Dreadnought fist where the unit’s VS Data wargear has one', () => {
  expect(vsSpelling('Dreadnought Fist', new Set(['dreadnought-fist', 'dreadnought-combat-weapon']))).toBe('dreadnought-fist')
})
