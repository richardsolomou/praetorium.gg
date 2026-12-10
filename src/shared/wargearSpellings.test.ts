import { describe, expect, it } from 'vitest'
import { vsSpelling, withoutBsdataExtras } from './wargearSpellings'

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

  // A Decimus Kill Team's Astartes shield is VS Data's storm shield; elsewhere an Astartes shield is an item of its own.
  const shields = new Set(['power-weapon', 'storm-shield'])

  it('reads a Decimus Kill Team’s Astartes shield as the storm shield VS Data gives it', () => {
    expect(vsSpelling('Astartes shield', shields, 'deathwatch.decimus-kill-team')).toBe('storm-shield')
  })

  it('keeps an Astartes shield apart from a storm shield on any other unit', () => {
    expect([vsSpelling('Astartes shield', shields, 'space-marines.command-squad'), vsSpelling('Astartes shield', shields)]).toEqual([
      'astartes-shield',
      'astartes-shield',
    ])
  })
})

describe('withoutBsdataExtras', () => {
  const voidscarred = 'aeldari.corsair-voidscarred'
  // A ten-model squad with one each of the three models BSData alone arms with a close combat weapon.
  const specialists = (name: string) => (['shaderunner', 'soulweaver', 'wayseeker'].includes(name) ? 1 : 0)
  const bag = (entries: [string, number][]) => new Map(entries)

  it("drops the copies BSData gives the squad's specialists", () => {
    const held = bag([['close-combat-weapon', 10]])
    withoutBsdataExtras(held, voidscarred, 10, specialists)
    expect(held.get('close-combat-weapon')).toBe(7)
  })

  it('keeps every copy where the squad fields none of those models', () => {
    const held = bag([['close-combat-weapon', 10]])
    withoutBsdataExtras(held, voidscarred, 10, () => 0)
    expect(held.get('close-combat-weapon')).toBe(10)
  })

  it('keeps every copy where the squad holds other than one per model', () => {
    const held = bag([['close-combat-weapon', 9]])
    withoutBsdataExtras(held, voidscarred, 10, specialists)
    expect(held.get('close-combat-weapon')).toBe(9)
  })

  it('leaves another unit as BSData arms it', () => {
    const held = bag([['close-combat-weapon', 10]])
    withoutBsdataExtras(held, 'aeldari.corsair-voidreavers', 10, specialists)
    expect(held.get('close-combat-weapon')).toBe(10)
  })

  it('leaves any other surplus for translation to refuse', () => {
    const held = bag([
      ['close-combat-weapon', 10],
      ['power-sword', 11],
    ])
    withoutBsdataExtras(held, voidscarred, 10, specialists)
    expect(held.get('power-sword')).toBe(11)
  })
})
