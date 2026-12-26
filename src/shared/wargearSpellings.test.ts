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
  const blade = 'close-combat-weapon'
  const voidscarred = 'aeldari.corsair-voidscarred'
  // A ten-model squad with one each of the three models BSData alone arms with a close combat weapon.
  const specialists = (name: string) => (['shaderunner', 'soulweaver', 'wayseeker'].includes(name) ? 1 : 0)
  const surplus: [string, number] = ['power-sword', 11]

  it.each<[string, string, [string, number][], typeof specialists, [string, number][]]>([
    ["drops the copies BSData gives the squad's specialists", voidscarred, [[blade, 10]], specialists, [[blade, 7]]],
    ['keeps every copy where the squad fields none of those models', voidscarred, [[blade, 10]], () => 0, [[blade, 10]]],
    ['keeps every copy where the squad holds other than one per model', voidscarred, [[blade, 9]], specialists, [[blade, 9]]],
    ['leaves another unit as BSData arms it', 'aeldari.corsair-voidreavers', [[blade, 10]], specialists, [[blade, 10]]],
    ['leaves any other surplus for translation to refuse', voidscarred, [[blade, 10], surplus], specialists, [[blade, 7], surplus]],
  ])('%s', (_case, unit, armed, fielded, expected) => {
    const held = new Map(armed)
    withoutBsdataExtras(held, unit, 10, fielded)
    expect([...held]).toEqual(expected)
  })
})
