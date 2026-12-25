import { describe, expect, it } from 'vitest'
import { D3, flat, ruleFixture } from './combat.fixtures'
import { combatRuleAppliesTo, combatRuleChoices, combatRuleDefault, combatRuleMortalSources, type CombatRule } from './combatRules'

type Sources = Parameters<typeof combatRuleMortalSources>
/** The mortal wounds the ability's first reading inflicts. */
const mortals = (buff: CombatRule, phase: Sources[1], keywords: string[], used: Sources[3] = [], models = 1, toughness?: number) =>
  combatRuleMortalSources(
    [{ name: 'Ability', effects: combatRuleChoices(buff)[0]!.effects }],
    phase,
    keywords,
    used,
    models,
    toughness,
  ).map(({ ability }) => ability)
const charge =
  'Each time this model ends a Charge move, select one enemy unit within Engagement Range of this model and roll one D6: on a 2-5, that unit suffers D3 mortal wounds; on a 6, that unit suffers D3+3 mortal wounds.'
const shooting =
  'At the start of your Shooting phase, select one enemy VEHICLE unit within 12" of this model and roll one D6: on a 2+, that enemy unit suffers D3 mortal wounds and this model regains up to that many lost wounds.'
const arcing =
  "In your Shooting phase, each time you select a target for this model's arc cannon, roll one D6 for the target unit and one D6 for every other enemy unit within 3\" of the target unit. On a 5+, the unit being rolled for is struck by arcing energies; after resolving all of this model's attacks against the target unit, each unit struck by arcing energies suffers D3 mortal wounds."

describe('separate mortal-wound abilities', () => {
  it('hides a vehicle-only ability when the chosen opponent is infantry', () =>
    expect(combatRuleAppliesTo(ruleFixture(shooting), 'attacker', ['Infantry'])).toBe(false))
  it('keeps charge mortals off until the player confirms the condition', () => expect(combatRuleDefault(ruleFixture(charge))).toBe(0))
  it('preserves the two charge roll outcomes before melee attacks', () => {
    expect(combatRuleChoices(ruleFixture(charge))).toEqual([
      {
        label: 'Charged this turn · Target in Engagement Range',
        effects: [
          {
            role: 'attacker',
            phases: ['melee'],
            mortalWounds: {
              timing: 'before',
              rolls: 1,
              outcomes: [
                { min: 2, max: 5, damage: D3 },
                { min: 6, max: 6, damage: { dice: 1, sides: 3, bonus: 3 } },
              ],
            },
          },
        ],
      },
    ])
  })
  it('uses surviving models rather than the starting size for per-model mortal rolls', () => {
    const buff = ruleFixture(
      'Each time this unit ends a Charge move, select one enemy unit within Engagement Range of this unit and roll one D6 for each model in this unit: for each 4+, that enemy unit suffers D3 mortal wounds.',
      { models: 6 },
    )
    expect(mortals(buff, 'melee', [], [], 3)[0]?.rolls).toBe(3)
  })
  it('keeps a shooting ability off targets without the required keyword', () => {
    expect(mortals(ruleFixture(shooting), 'ranged', ['Infantry'])).toEqual([])
  })
  it('includes eligible shooting mortals before attacks', () => {
    expect(mortals(ruleFixture(shooting), 'ranged', ['Vehicle'])).toEqual([
      { timing: 'before', rolls: 1, outcomes: [{ min: 2, max: 6, damage: D3 }] },
    ])
  })
  it('does not carry shooting mortals into the fight phase', () => {
    expect(mortals(ruleFixture(shooting), 'melee', ['Vehicle'])).toEqual([])
  })
  it('does not add arcing mortals when its weapon is not being fired', () => {
    expect(mortals(ruleFixture(arcing), 'ranged', [], [{ profile: { name: 'Other cannon' } }])).toEqual([])
  })
  it('resolves arcing mortals after the selected weapon attacks', () => {
    expect(mortals(ruleFixture(arcing), 'ranged', [], [{ profile: { name: 'Arc cannon' } }])).toEqual([
      { timing: 'after', rolls: 1, outcomes: [{ min: 5, max: 6, damage: D3 }] },
    ])
  })
  it.each([
    ['a self-sacrificing ability without allocating the lost model', ' This model is then destroyed.'],
    ['an unknown extra mortal effect', ' Double the target damage.'],
  ])('does not enable %s', (_, rider) => {
    expect(combatRuleChoices(ruleFixture(charge + rider))).toEqual([])
  })
  it('destroys one model for mortal wounds that roll one higher against the named keyword', () => {
    const drill = ruleFixture(
      'At the start of the Fight phase, if this unit is within Engagement Range of one or more enemy units, you can select one model in this unit to destroy. If you do, select one enemy unit within Engagement Range of that model and roll one D6, adding 1 to the result if that unit is a VEHICLE. On a 2-5, that unit suffers D3 mortal wounds; on a 6+, that unit suffers 3 mortal wounds.',
    )
    const bands = (keywords: string[]) =>
      mortals(drill, 'melee', keywords, [], 3).map(({ sacrifice, outcomes }) => [
        sacrifice,
        outcomes.map(({ min, max }) => `${min}-${max}`),
      ])
    expect([bands(['Infantry']), bands(['Vehicle'])]).toEqual([[[1, ['2-5', '6-6']]], [[1, ['1-4', '5-6']]]])
  })
  it("rolls a die for each point of the charging model's Toughness, capped at six mortal wounds", () => {
    const crushing = ruleFixture(
      '**When:** Your Charge phase, just after a friendly **MONSTER/VEHICLE** unit ends a **charge move**.\n\n**Target:** That **MONSTER/VEHICLE** unit\n\n**Effect:** Resolve the following sequence:\n\n**1.** Select one enemy unit **engaged** with your unit.\n\n**2.** Select one model in your unit **engaged** with that enemy unit.\n\n**3.** Roll a number of D6 equal to the T characteristic of that model: for each 1, your unit suffers 1 **mortal wound**; for each 5+, that enemy unit suffers 1 **mortal wound** (to a maximum of 6 **mortal wounds** per unit)',
      { scope: 'stratagem', phases: ['melee'] },
    )
    expect(mortals(crushing, 'melee', [], [], 1, 10)).toEqual([
      {
        timing: 'before',
        rolls: 10,
        limit: 6,
        perToughness: true,
        outcomes: [{ min: 5, max: 6, damage: flat(1) }],
      },
    ])
  })
})
