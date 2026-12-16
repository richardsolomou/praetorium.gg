import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { CombatRule } from '../core/combatRules'
import { textToken } from '../core/sourceText'
import { readableCombatant, withEnhancementWeapons } from './rosterCombatRules'

const words = 'Each time a model in this unit makes an attack, re-roll a Hit roll of 1.'
const tokenFor = (value: string) =>
  textToken({ file: '000000aa', transform: 'plain', hash: createHash('sha256').update(value).digest('hex').slice(0, 16) })
const rule = (description: string, keywords: string[] = []): CombatRule => ({
  id: 'stratagem:reroll',
  name: 'Re-roll',
  source: '1 CP',
  description,
  scope: 'stratagem',
  phases: ['ranged'],
  keywords,
})

const readableRules = (rules: CombatRule[]) => readableCombatant({ rules, companions: [] }).rules

describe('rules the simulator can compile on a device without their words', () => {
  it('keeps a rule that carries its own words', () => {
    expect(readableRules([rule(words)])).toEqual([rule(words)])
  })

  it('leaves out a rule named by a token that nothing recorded', () => {
    expect(readableRules([rule(tokenFor(words))])).toEqual([])
  })

  it('keeps a rule named by a token whose reading the server recorded', () => {
    const placed = rule(tokenFor(words))
    const recorded: CombatRule = { ...placed, reading: { compiled: null, legacy: [], legacyDefault: 0, roles: ['attacker'] } }
    expect(readableRules([recorded])).toEqual([recorded])
  })
})

describe('the weapon an Enhancement gives a VS pick', () => {
  const sword = { id: 'sword-line', name: "Imperium's Sword", type: 'Melee Weapons', values: [] }
  const option = {
    id: 'sword-option',
    name: "Imperium's Sword",
    profiles: [{ id: 'sword-line', name: "Imperium's Sword", typeName: 'Melee Weapons' }],
  }
  const loaded = {
    index: { definitions: new Map([[option.id, option]]), shared: new Map() },
    vsRoster: { enhancements: { 'brethren/sword-option': 'brethren.sword' } },
  } as never
  const pick = { entryId: 'apothecary', vs: { models: {}, options: {}, enhancement: 'brethren.sword' } }
  const catalogue = [{ name: 'Apothecary', models: 1, weapons: [{ name: "Imperium's Sword", count: 1, profileIds: ['sword-line'] }] }]

  it('is held once by a bearer VS Data already arms with it', () => {
    const armed = {
      sheet: { profiles: [] } as never,
      carriers: [{ name: 'Apothecary', models: 1, weapons: [{ name: 'Imperium’s Sword', count: 1, profileIds: ['vs:sword'] }] }],
    }
    const { carriers } = withEnhancementWeapons(loaded, pick, { profiles: [sword] } as never, catalogue, armed)
    expect(carriers[0]!.weapons).toHaveLength(1)
  })

  it('is held once by a bearer VS Data arms with it under its name without the article', () => {
    const thief = { id: 'thief-line', name: 'The Thief of Secrets', type: 'Melee Weapons', values: [] }
    const given = { id: 'thief-option', name: 'The Thief of Secrets', profiles: [{ ...thief, typeName: 'Melee Weapons' }] }
    const book = {
      index: { definitions: new Map([[given.id, given]]), shared: new Map() },
      vsRoster: { enhancements: { 'book/thief-option': 'book.thief' } },
    } as never
    const bearer = { entryId: 'lord', vs: { models: {}, options: {}, enhancement: 'book.thief' } }
    const catalogued = [{ name: 'Lord', models: 1, weapons: [{ name: 'The Thief of Secrets', count: 1, profileIds: [thief.id] }] }]
    const armed = {
      sheet: { profiles: [] } as never,
      carriers: [{ name: 'Lord', models: 1, weapons: [{ name: 'Thief of Secrets', count: 1, profileIds: ['vs:thief'] }] }],
    }
    const { carriers } = withEnhancementWeapons(book, bearer, { profiles: [thief] } as never, catalogued, armed)
    expect(carriers[0]!.weapons).toHaveLength(1)
  })

  it('is given at the catalogue’s profile to a bearer VS Data does not arm with it', () => {
    const pistol = { name: 'Absolvor bolt pistol', count: 1, profileIds: ['vs:pistol'] }
    const armed = { sheet: { profiles: [] } as never, carriers: [{ name: 'Apothecary', models: 1, weapons: [pistol] }] }
    const given = withEnhancementWeapons(loaded, pick, { profiles: [sword] } as never, catalogue, armed)
    expect(given.carriers[0]!.weapons.map(({ name, profileIds }) => [name, profileIds])).toEqual([
      ['Absolvor bolt pistol', ['vs:pistol']],
      ["Imperium's Sword", ['sword-line']],
    ])
    expect(given.sheet.profiles.map(({ id }) => id)).toEqual(['sword-line'])
  })
})
