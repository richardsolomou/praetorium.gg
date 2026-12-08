import { describe, expect, it } from 'vitest'
import { carrierModelProfiles, type CombatCarrier } from '../core/combatLoadout'
import { activeCombatRules, effectModels, type CombatRule } from '../core/combatRules'
import { datasheetFixture } from '../core/datasheet.fixtures'
import type { VsProfilesIndex } from './vsDataProfiles'
import { withSaves } from './vsDataSaves'
import { vsOnlyCarriers, vsOnlySaves } from './vsOnlySheet'

// A unit only VS Data defines, of two stat lines: a Sergeant's with an invulnerable save against every attack, and the
// Troopers' with one against ranged attacks alone and another only under a condition.
const lines: VsProfilesIndex['lines'][string]['unit'] = [
  {
    id: 'host.squad.sergeant',
    name: 'Sergeant',
    modelIds: ['host.squad.sergeant'],
    values: { toughness: '4', save: '3+', wounds: '3' },
    saves: [{ roll: 4 }],
  },
  {
    id: 'host.squad.trooper',
    name: 'Trooper',
    modelIds: ['host.squad.trooper'],
    values: { toughness: '4', save: '3+', wounds: '2' },
    saves: [
      { roll: 5, against: 'ranged' },
      { roll: 4, conditional: true },
    ],
  },
]
// Its sheet's profiles, one per line as `vsOnlySheet` prints them, each named after the line rather than the model.
const sheet = datasheetFixture({
  id: 'vs:host.squad',
  name: 'Squad',
  profiles: lines.map((line) => ({
    id: `vs:${line.id}`,
    name: line.name,
    type: 'Unit',
    values: [
      { name: 'T', value: line.values.toughness! },
      { name: 'Sv', value: line.values.save! },
      { name: 'W', value: line.values.wounds! },
    ],
  })),
})
const carrier = (model: string, name: string, models: number): CombatCarrier => ({ name, model, models, weapons: [] })

const carriers = () =>
  vsOnlyCarriers(lines, [carrier('host.squad.sergeant', 'Squad Leader', 1), carrier('host.squad.trooper', 'Squad Member', 4)])

describe('a unit only VS Data defines of several stat lines', () => {
  it('counts each model on its own line', () => {
    expect(
      carriers().map((placed) => [placed.models, carrierModelProfiles(placed, sheet.profiles).map((at) => sheet.profiles[at]!.name)]),
    ).toEqual([
      [1, ['Sergeant']],
      [4, ['Trooper']],
    ])
  })

  it('keeps an invulnerable save its lines limit to some attacks, or to a condition, as a rule', () => {
    const saved = withSaves({ selected: sheet, rules: [] as CombatRule[] }, vsOnlySaves(lines))
    expect([
      saved.selected.profiles.map((profile) => profile.values.find((value) => value.name === 'InSv')?.value ?? null),
      saved.rules.map((rule) => [rule.name, rule.reading?.compiled?.choices[0]?.effects[0]?.phases, rule.reading?.compiled?.defaultChoice]),
    ]).toEqual([
      ['4+', null],
      [
        ['Invulnerable save 5+', ['ranged'], 1],
        ['Invulnerable save 4+', ['ranged', 'melee'], 0],
      ],
    ])
  })

  it('protects only the models of the line whose save it is', () => {
    const { rules } = withSaves({ selected: sheet, rules: [] as CombatRule[] }, vsOnlySaves(lines))
    const placed = carriers()
    expect(
      rules.map((rule) => {
        const reached = effectModels(rule.reading!.compiled!.choices[0]!.effects[0]!, rule, { sheet, carriers: placed })
        return placed.map((at) => (reached ? reached(at) : at.models))
      }),
    ).toEqual([
      [0, 4],
      [0, 4],
    ])
  })

  it('names apart saves of one roll that protect different models or hold under different conditions', () => {
    const differing = lines.map((line, at) => ({
      ...line,
      saves: [
        { roll: 5, against: at ? ('ranged' as const) : ('melee' as const) },
        { roll: 4, conditional: true as const },
      ],
    }))
    const { rules } = withSaves({ selected: sheet, rules: [] as CombatRule[] }, vsOnlySaves(differing))
    const on = Object.fromEntries(rules.map((rule) => [`${rule.source}:${rule.name}`, 1]))
    expect([rules.map((rule) => rule.name), activeCombatRules(rules, on).length]).toEqual([
      [
        'Invulnerable save 5+ (Sergeant, melee)',
        'Invulnerable save 4+ (Sergeant, conditional)',
        'Invulnerable save 5+ (Trooper, ranged)',
        'Invulnerable save 4+ (Trooper, conditional)',
      ],
      4,
    ])
  })
})
