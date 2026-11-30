import { describe, expect, it } from 'vitest'
import { vsSpelling } from './wargearSpellings'

describe('a Legends weapon BSData names otherwise than VS Data', () => {
  it.each([
    ['Twin lightning claws', 'twin-lighting-claws'],
    ['Twin Furioso fists', 'twin-furioso-fist'],
    ['Monstrous weapons', 'monstrous-weapon'],
    ['Centurion assault launchers', 'centurion-assault-launcher'],
    ['Multi-laser', 'militarum-multi-laser'],
    ['Hellstrike missile array', 'hellstrike-missile-battery'],
    ['Kheres assault cannon', 'kheres-pattern-assault-cannon'],
  ])('reads %s as VS Data spells it', (name, vsKey) => {
    expect(vsSpelling(name, new Set([vsKey]))).toBe(vsKey)
  })
})
