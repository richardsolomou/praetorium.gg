import { describe, expect, it } from 'vitest'
import { withEnhancementWeapons } from './rosterCombatRules'

describe('the weapon an Enhancement gives a VS pick', () => {
  const profile = { range: 'melee' as const, attacks: 4, skill: 2, strength: 5, armourPenetration: -2, damage: 'D3', keywords: [] }
  const recording = (enhancement: string, weapon: string) =>
    ({ vsRoster: { facts: { [`ability:${enhancement}`]: { givenWeapon: { weapon, profile } } } }, keywords: [] }) as never
  const loaded = recording('brethren.sword', "Imperium's Sword")
  const pick = { entryId: 'apothecary', vs: { models: {}, options: {}, enhancement: 'brethren.sword' } }

  it('is held once by a bearer VS Data already arms with it', () => {
    const armed = {
      sheet: { profiles: [] } as never,
      carriers: [{ name: 'Apothecary', models: 1, weapons: [{ name: 'Imperium’s Sword', count: 1, profileIds: ['vs:sword'] }] }],
    }
    const { carriers } = withEnhancementWeapons(loaded, pick, armed)
    expect(carriers[0]!.weapons).toHaveLength(1)
  })

  it('is held once by a bearer VS Data arms with it under its name without the article', () => {
    const bearer = { entryId: 'lord', vs: { models: {}, options: {}, enhancement: 'book.thief' } }
    const armed = {
      sheet: { profiles: [] } as never,
      carriers: [{ name: 'Lord', models: 1, weapons: [{ name: 'Thief of Secrets', count: 1, profileIds: ['vs:thief'] }] }],
    }
    const { carriers } = withEnhancementWeapons(recording('book.thief', 'The Thief of Secrets'), bearer, armed)
    expect(carriers[0]!.weapons).toHaveLength(1)
  })

  it('is given at its record’s profile to a bearer VS Data does not arm with it', () => {
    const pistol = { name: 'Absolvor bolt pistol', count: 1, profileIds: ['vs:pistol'] }
    const armed = { sheet: { profiles: [] } as never, carriers: [{ name: 'Apothecary', models: 1, weapons: [pistol] }] }
    const given = withEnhancementWeapons(loaded, pick, armed)
    expect(given.carriers[0]!.weapons.map(({ name, profileIds }) => [name, profileIds])).toEqual([
      ['Absolvor bolt pistol', ['vs:pistol']],
      ["Imperium's Sword", ['given:brethren.sword']],
    ])
    expect(given.sheet.profiles.map(({ id }) => id)).toEqual(['given:brethren.sword'])
  })
})
