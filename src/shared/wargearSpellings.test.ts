import { describe, expect, it } from 'vitest'
import { vsSpelling } from './wargearSpellings'

it('reads a Dreadnought fist as the Dreadnought combat weapon a unit’s VS Data wargear names instead', () => {
  expect(vsSpelling('Dreadnought fist', new Set(['dreadnought-combat-weapon', 'storm-bolter']))).toBe('dreadnought-combat-weapon')
})

it('keeps a Dreadnought fist where the unit’s VS Data wargear has one', () => {
  expect(vsSpelling('Dreadnought Fist', new Set(['dreadnought-fist', 'dreadnought-combat-weapon']))).toBe('dreadnought-fist')
})

describe('vsSpelling', () => {
  // BSData holds a Recon drone as a piece of its own with the cannon inside it: spelling the cannon as the drone counts it twice.
  it('keeps a weapon held inside a drone apart from the drone', () => {
    expect(vsSpelling('Drone burst cannon', new Set(['recon-drone']))).toBe('drone-burst-cannon')
  })
})
