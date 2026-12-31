import { describe, expect, it } from 'vitest'
import { carrierModelProfiles, type CombatCarrier } from '../core/combatLoadout'
import { activeCombatRules, type CombatRule } from '../core/combatRules'
import { combatUnitTarget } from '../core/combatUnit'
import { datasheetFixture } from '../core/datasheet.fixtures'
import { vsBearerLineId } from '../core/vsDataBuild'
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
  it('stands a model bearing a piece its line prints a line of its own for on that line, as a Tomb Blade with Shieldvanes', () => {
    const vanes = 'vs:host.squad.shieldvanes'
    const borne = vsBearerLineId('vs:host.squad.trooper', vanes)
    const profiles = [...sheet.profiles, { id: borne, name: 'Trooper (Shieldvanes)', type: 'Unit', values: [{ name: 'Sv', value: '2+' }] }]
    const placed = vsOnlyCarriers(
      lines,
      [
        carrier('host.squad.trooper', 'Squad Member', 3),
        { ...carrier('host.squad.trooper', 'Squad Member', 1), abilities: { [vanes]: 1 } },
      ],
      profiles,
    )
    expect(placed.map((one) => one.modelProfileIds)).toEqual([['vs:host.squad.trooper'], [borne]])
  })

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

  it('makes a save every line prints alike one rule for the whole unit, as each Howling Banshee’s', () => {
    const alike = lines.map((line) => ({
      ...line,
      saves: [
        { roll: 5, against: 'ranged' as const },
        { roll: 4, against: 'melee' as const },
      ],
    }))
    const saved = withSaves({ selected: sheet, rules: [] as CombatRule[] }, vsOnlySaves(alike))
    const unit = { sheet: saved.selected, carriers: carriers(), models: 5, rules: activeCombatRules(saved.rules, {}) }
    expect(
      (['ranged', 'melee'] as const).map((phase) =>
        combatUnitTarget(unit, phase).target?.groups.map((group) => [group.models, group.invulnerable]),
      ),
    ).toEqual([
      [
        [1, 5],
        [4, 5],
      ],
      [
        [1, 4],
        [4, 4],
      ],
    ])
  })

  it('protects only the models of the line whose save it is', () => {
    // Both lines now print the same name. The Sergeant's model record still puts it on its own line.
    const namesake = { ...sheet, profiles: sheet.profiles.map((profile) => ({ ...profile, name: 'Marine' })) }
    const saved = withSaves({ selected: namesake, rules: [] as CombatRule[] }, vsOnlySaves(lines))
    const unit = { sheet: saved.selected, carriers: carriers(), models: 5, rules: activeCombatRules(saved.rules, {}) }
    expect(combatUnitTarget(unit, 'ranged').target?.groups.map((group) => [group.models, group.invulnerable])).toEqual([
      [1, 4],
      [4, 5],
    ])
  })

  it('tells apart saves of one roll that protect different models or hold under different conditions', () => {
    // The Sergeant's against melee attacks and the Troopers' against ranged ones, and two of the Troopers' under conditions.
    const [sergeant, trooper] = lines
    const differing: typeof lines = [
      { ...sergeant!, saves: [{ roll: 5, against: 'melee' }] },
      {
        ...trooper!,
        saves: [
          { roll: 5, against: 'ranged' },
          { roll: 4, conditional: true, summary: 'While it is in **cover**.' },
          { roll: 4, conditional: true, summary: 'While it is in **cover**.' },
        ],
      },
    ]
    const { rules } = withSaves({ selected: sheet, rules: [] as CombatRule[] }, vsOnlySaves(differing))
    const on = Object.fromEntries(rules.map((rule) => [`${rule.source}:${rule.name}`, 1]))
    expect([
      rules.map((rule) => [rule.name, rule.description]),
      new Set(rules.map((rule) => rule.id)).size,
      activeCombatRules(rules, on).length,
    ]).toEqual([
      [
        ['Invulnerable save 5+ (Sergeant, melee)', 'Against melee attacks'],
        ['Invulnerable save 5+ (Trooper, ranged)', 'Against ranged attacks'],
        ['Invulnerable save 4+ (Trooper, conditional, 1)', 'While it is in cover.'],
        ['Invulnerable save 4+ (Trooper, conditional, 2)', 'While it is in cover.'],
      ],
      4,
      4,
    ])
  })
})
