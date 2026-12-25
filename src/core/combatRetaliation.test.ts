import { describe, expect, it } from 'vitest'
import { activeCombatRules, type CombatRuleEffect } from './combatRules'
import { type CombatantSnapshot, combatMatchup, noExclusions, resolveCombatRequest } from './combatMatchup'
import { combatRetaliations } from './combatRetaliation'
import { datasheetFixture } from './datasheet.fixtures'

const values = (stats: Record<string, string>) => Object.entries(stats).map(([name, value]) => ({ name, value }))
type Blade = { A: string; WS: string; S: string; AP: string; D: string }
/** A unit of like models with one melee weapon each, whose rule lets the destroyed ones answer. */
const unit = (
  name: string,
  models: number,
  stats: { T: string; Sv: string; W: string },
  blade: Blade,
  effect?: Partial<CombatRuleEffect>,
): CombatantSnapshot => ({
  sheet: datasheetFixture({
    id: name,
    name,
    keywords: ['Infantry'],
    profiles: [
      { id: `${name}:model`, name, type: 'Unit', values: values(stats) },
      { id: `${name}:blade`, name: 'Blade', type: 'Melee Weapons', count: models, values: values(blade) },
    ],
  }),
  models,
  carriers: [{ name, models, weapons: [{ name: 'Blade', count: models, profileIds: [`${name}:blade`] }] }],
  rules: effect ? [{ name: 'Last Stand', source: name, effects: [{ role: 'defender', phases: ['melee'], ...effect }] }] : [],
})
// 10 Assault Intercessors with chainswords.
const attackers = unit('Attackers', 10, { T: '5', Sv: '3+', W: '2' }, { A: '4', WS: '3+', S: '5', AP: '-1', D: '1' })
const answered = (defender: CombatantSnapshot) => {
  const matchup = combatMatchup(attackers, defender, { preferences: {}, excluded: noExclusions(), allocation: [] })
  return combatRetaliations(attackers, defender, 'melee', resolveCombatRequest(matchup.request({})).melee!.result!)
}
const figures = (defender: CombatantSnapshot) =>
  answered(defender).map((entry) =>
    'error' in entry ? entry : [entry.when, Number(entry.result.meanDamage.toFixed(2)), Number(entry.result.meanKills.toFixed(2))],
  )

// Each figure is worked by hand from the stat lines: the chance of each number destroyed, of each staying on its roll, and
// of what those models' own attacks then do.
describe('what destroyed models do to their attackers', () => {
  const wraithblades = { T: '6', Sv: '2+', W: '3' }
  const ghostswords = { A: '5', WS: '4+', S: '5', AP: '-2', D: '2' }
  it('answers with the models that stay on their roll, as Malevolent Souls does', () =>
    expect(figures(unit('Wraithblades', 5, wraithblades, ghostswords, { afterDestroyed: { min: 3, when: 'after-attacker' } }))).toEqual([
      ['after-attacker', 0.72, 0.36],
    ]))
  it('counts a fight the model survives as losing nothing, as Strikes of Retribution does', () =>
    expect(
      figures(
        unit(
          'Belial',
          1,
          { T: '6', Sv: '2+', W: '6' },
          { A: '6', WS: '2+', S: '6', AP: '-3', D: '2' },
          {
            afterDestroyed: { min: 2, when: 'with-unit' },
          },
        ),
      ),
    ).toEqual([['with-unit', 0.34, 0.17]]))
  it('rolls mortal wounds on the unit that destroyed the model, as Death Visions does', () => {
    const outcomes = [
      { min: 2, max: 3, damage: { dice: 1, sides: 3 as const, bonus: 0 } },
      { min: 4, max: 5, damage: { dice: 0, sides: 6 as const, bonus: 3 } },
      { min: 6, max: 6, damage: { dice: 1, sides: 3 as const, bonus: 3 } },
    ]
    const captain = unit(
      'Captain',
      1,
      { T: '5', Sv: '3+', W: '5' },
      { A: '8', WS: '2+', S: '5', AP: '-1', D: '2' },
      {
        mortalWounds: { timing: 'after', rolls: 1, outcomes, onDestroyer: true },
      },
    )
    expect(figures(captain)).toEqual([['after-attacker', 2.05, 0.77]])
  })
  it('rolls once for each such model destroyed', () => {
    const outcomes = [{ min: 1, max: 6, damage: { dice: 0, sides: 6 as const, bonus: 1 } }]
    const effect = { mortalWounds: { timing: 'after' as const, rolls: 1, outcomes, onDestroyer: true as const } }
    // Three models no attack leaves standing give back one wound each, and a most of one caps each of them alone.
    const doomed = (limit?: number, models = 3) =>
      unit('Doomed', models, { T: '1', Sv: '7+', W: '1' }, ghostswords, { mortalWounds: { ...effect.mortalWounds, limit } })
    const [[, wounds]] = figures(doomed()) as [[string, number]]
    const [[, capped]] = figures(doomed(1)) as [[string, number]]
    expect([wounds, capped]).toEqual([3, 3])
    // More models than the engine takes separate abilities for are refused in words.
    expect(answered(doomed(1, 25))).toEqual([{ rule: 'Last Stand', error: 'Too many of its models can be destroyed to work out.' }])
  })
  it('refuses models carrying different weapons, as which of them fell is the player’s to say', () => {
    const squad = unit('Squad', 5, wraithblades, ghostswords, { afterDestroyed: { when: 'after-attacker' } })
    const [carrier] = squad.carriers
    const mixed = {
      ...squad,
      // The Champion's two blades make six among five models.
      sheet: { ...squad.sheet, profiles: squad.sheet.profiles.map((profile) => (profile.count ? { ...profile, count: 6 } : profile)) },
      carriers: [
        { ...carrier!, models: 4, weapons: [{ ...carrier!.weapons[0]!, count: 4 }] },
        { ...carrier!, name: 'Champion', models: 1, weapons: [{ ...carrier!.weapons[0]!, count: 2 }] },
      ],
    }
    expect(answered(mixed)).toEqual([{ rule: 'Last Stand', error: 'Its models carry different weapons, so which ones fell is unknown.' }])
  })
  // The page answers for a rule the player switched on even where it does nothing, and leaves out one that is always on.
  it.each([
    ['a model that falls', '1'],
    ['a model that never falls', '50'],
  ])('says which rule the player switched on, for %s', (_, W) => {
    const marked = (defaultChoice: number) => {
      const effects: CombatRuleEffect[] = [{ role: 'defender', phases: ['melee'], afterDestroyed: { when: 'after-attacker' } }]
      const rule = {
        id: 'last-stand',
        name: 'Last Stand',
        source: '1 CP',
        description: '',
        scope: 'stratagem' as const,
        reading: {
          compiled: { choices: [{ label: 'Active', effects }], defaultChoice },
          legacy: [],
          legacyDefault: 0,
          roles: ['defender' as const],
        },
      }
      const defender = unit('Defender', 1, { ...wraithblades, W }, ghostswords)
      const [entry] = answered({ ...defender, rules: activeCombatRules([rule], { '1 CP:Last Stand': 1 }) })
      return entry && 'result' in entry ? [entry.result.meanDamage > 0, entry.switchedOn] : entry
    }
    expect([marked(0), marked(1)]).toEqual([
      [W === '1', true],
      [W === '1', undefined],
    ])
  })
})
