import { expect, it } from 'vitest'
import { focusFireOrderProblems, focusFireSequence, focusFireShares, type FocusFireSide, type FocusFireStep } from './combatFocusFire'
import { resolveCombatRequest, type CombatantSnapshot } from './combatMatchup'
import { activeCombatRules, combatRuleKey, type CombatRule } from './combatRules'
import { profileValues as values } from './combat.fixtures'
import { datasheetFixture } from './datasheet.fixtures'

/** One two-wound model without a save, whose two shots do `damage` each. */
const unit = (damage: string): CombatantSnapshot => ({
  sheet: datasheetFixture({
    keywords: ['Infantry'],
    profiles: [
      { id: 'model', name: 'Unit', type: 'Unit', values: values({ T: '4', Sv: '7+', W: '2' }) },
      { id: 'gun', name: 'Gun', type: 'Ranged Weapons', count: 1, values: values({ A: '2', BS: '3+', S: '4', AP: '0', D: damage }) },
    ],
  }),
  models: 1,
  carriers: [{ name: 'Unit', models: 1, weapons: [{ name: 'Gun', count: 1, profileIds: ['gun'] }] }],
})
const side = (snapshot: CombatantSnapshot, rules: CombatRule[] = []): FocusFireSide => {
  const choices = Object.fromEntries(rules.map((rule) => [combatRuleKey(rule), 1]))
  return { name: 'Unit', snapshot: rules.length ? { ...snapshot, rules: activeCombatRules(rules, choices) } : snapshot, rules, choices }
}
const shoots = (attacker: FocusFireSide): FocusFireStep => ({ side: attacker, phase: 'ranged', adjustments: {}, preferences: {} })
const fights = (attacker: FocusFireSide): FocusFireStep => ({ ...shoots(attacker), phase: 'melee' })
const stratagem = (role: 'attacker' | 'defender', label = 'Active'): CombatRule => ({
  id: 'stratagem',
  name: 'Hold Fast',
  source: '1 CP',
  description: '',
  scope: 'stratagem',
  reading: {
    compiled: { choices: [{ label, effects: [{ role, phases: ['ranged'], invulnerable: 4 }] }], defaultChoice: 0 },
    legacy: [],
    legacyDefault: 0,
    roles: [role],
  },
})

it('gives each attacker what it adds, so the shares make the whole result', () => {
  const { refusals, request } = focusFireSequence(side(unit('1')), [shoots(side(unit('1'))), shoots(side(unit('2')))])
  expect(refusals).toEqual([[], []])
  const results = resolveCombatRequest(request!).steps!.results
  const shares = focusFireShares(results, [0, 1])
  expect(shares[0]!.damage).toBeCloseTo(results[0]!.meanDamage, 12)
  expect(shares[1]!.damage).toBeGreaterThan(0)
  expect(shares.reduce((total, { damage }) => total + damage, 0)).toBeCloseTo(results[1]!.meanDamage, 12)
  expect(shares.reduce((total, { kills }) => total + kills, 0)).toBeCloseTo(results[1]!.meanKills, 12)
})

it('adds a unit’s shooting and melee into one share, whoever attacks between them', () => {
  const after = [1, 3, 4, 4.5].map((meanDamage) => ({ meanDamage, meanKills: meanDamage / 2 }))
  expect(focusFireShares(after, [0, 1, 0, 1])).toEqual([
    { damage: 2, kills: 1 },
    { damage: 2.5, kills: 1.25 },
  ])
})

it('refuses the second attacker against a Stratagem the defender uses against one', () => {
  const defender = side(unit('1'), [stratagem('defender')])
  const attacks = [shoots(side(unit('1'))), shoots(side(unit('1')))]
  const { refusals, request } = focusFireSequence(defender, attacks)
  expect(refusals).toEqual([[], [expect.stringContaining('Hold Fast is used against one attacking unit')]])
  expect(request!.steps!.inputs).toHaveLength(1)
  expect(focusFireSequence(defender, attacks.slice(0, 1)).refusals).toEqual([[]])
})

it('applies a phase-long Stratagem for the defender to every attacker in its phase', () => {
  const rule = { ...stratagem('defender'), stratagem: { duration: 'phase', target: 'friendly' } } as const
  const attacker = side(unit('1'))
  const attacks = [shoots(attacker), shoots(attacker), fights(attacker)]
  const { refusals, steps, request } = focusFireSequence(side(unit('1'), [rule]), attacks)
  expect(refusals).toEqual([[], [], []])
  expect(request?.steps?.inputs).toHaveLength(3)
  expect(steps.map(({ input }) => input?.target.groups[0]?.invulnerable ?? null)).toEqual([4, 4, null])
  const enemy = { ...rule, stratagem: { ...rule.stratagem, target: 'enemy' } } as const
  expect(focusFireSequence(side(unit('1'), [enemy]), attacks).refusals[1]).toHaveLength(1)
})

it('reads each defensive effect endpoint before carrying it to the next attacker', () => {
  const rule = { ...stratagem('defender'), stratagem: { target: 'friendly' } } as const
  const choice = rule.reading!.compiled!.choices[0]!
  const attacker = side(unit('1'))
  const attacks = [shoots(attacker), shoots(attacker)]
  const replay = (lasts: (typeof choice.effects)[number]['lasts'], target: CombatRule['stratagem'] = rule.stratagem) => {
    const reading = {
      ...rule.reading!,
      compiled: { defaultChoice: 0, choices: [{ ...choice, effects: choice.effects.map((effect) => ({ ...effect, lasts })) }] },
    }
    return focusFireSequence(side(unit('1'), [{ ...rule, reading, stratagem: target }]), attacks)
  }
  expect(replay('phase').request?.steps?.inputs.map((input) => input.target.groups[0]?.invulnerable)).toEqual([4, 4])
  expect(replay('next-command-phase').refusals).toEqual([[], []])
  for (const lasts of ['attacks', 'attack', null] as const) {
    expect(replay(lasts).request?.steps?.inputs).toHaveLength(1)
  }
  expect(replay('phase', {}).request?.steps?.inputs).toHaveLength(1)
  expect(replay('phase', { target: 'friendly', targetIncomplete: true }).request?.steps?.inputs).toHaveLength(1)
  const phaseEffect = { ...choice.effects[0]!, phases: ['ranged', 'melee'] as const, lasts: 'phase' as const }
  const reading = {
    ...rule.reading!,
    compiled: { defaultChoice: 0, choices: [{ ...choice, effects: [{ ...phaseEffect, phases: [...phaseEffect.phases] }] }] },
  }
  const mixed = focusFireSequence(side(unit('1'), [{ ...rule, reading }]), [...attacks, fights(attacker)])
  expect(mixed.request?.steps?.inputs).toHaveLength(2)
})

it('refuses the second attacker against defences that follow the defender’s wounds', () => {
  const failing: CombatRule = { ...stratagem('defender', '1-3 wounds remaining'), scope: 'unit' }
  const { refusals } = focusFireSequence(side(unit('1'), [failing]), [shoots(side(unit('1'))), shoots(side(unit('1')))])
  expect(refusals[1]).toEqual([expect.stringContaining('changes how it defends as it loses wounds')])
})

it('refuses the second attacker in a phase against a defender that changes one attack’s Damage to 0, and not one in the next', () => {
  const effects = [
    { role: 'defender' as const, phases: ['ranged' as const, 'melee' as const], zeroDamage: { when: 'failed-save' as const, attacks: 1 } },
  ]
  const defender = side({ ...unit('1'), rules: [{ name: 'Ward', effects }] })
  const attacker = side(unit('1'))
  const { refusals } = focusFireSequence(defender, [shoots(attacker), shoots(attacker)])
  expect(refusals).toEqual([[], [expect.stringContaining('cannot follow how many are left')]])
  expect(focusFireSequence(defender, [shoots(attacker), fights(attacker)]).refusals).toEqual([[], []])
})

it('refuses one Stratagem used by two attackers in a phase', () => {
  const using = shoots(side(unit('1'), [stratagem('attacker')]))
  expect(focusFireOrderProblems([using, using])).toEqual([expect.stringContaining('Hold Fast is used once per shooting phase')])
  expect(focusFireOrderProblems([using, shoots(side(unit('1')))])).toEqual([])
})

it('counts uses by record, even when two records share a name or one record has two labels', () => {
  const first = { ...stratagem('attacker'), vsDataId: 'host-a.hold-fast', stratagem: { limit: 'phase' } } as const
  const other = { ...first, vsDataId: 'host-b.hold-fast' }
  const renamed = { ...first, name: 'Stand Firm' }
  const using = (rule: CombatRule) => shoots(side(unit('1'), [rule]))
  expect(focusFireOrderProblems([using(first), using(other)])).toEqual([])
  expect(focusFireOrderProblems([using(first), using(renamed)])).toHaveLength(1)
  expect(focusFireOrderProblems([using(first), using(stratagem('attacker'))])).toHaveLength(1)
})

it('shares a once-per-battle use across one unit’s phases but refuses its use on a second unit', () => {
  const rule = { ...stratagem('attacker'), vsDataId: 'host.hold-fast', stratagem: { limit: 'battle' } } as const
  const first = side(unit('1'), [rule])
  expect(focusFireOrderProblems([shoots(first), fights(first)])).toEqual([])
  expect(focusFireOrderProblems([shoots(first), fights(side(unit('1'), [rule]))])).toEqual([
    expect.stringContaining('Hold Fast is used once per battle'),
  ])
})

it('refuses another unit shooting beside Fire Overwatch, and lets it fight', () => {
  const overwatch = side({
    ...unit('1'),
    rules: [{ name: 'Fire Overwatch', effects: [{ role: 'attacker', phases: ['ranged'], options: { snapShooting: 6 } }] }],
  })
  const refused = (...attacks: FocusFireStep[]) => focusFireSequence(side(unit('1')), attacks).refusals
  const reason = expect.stringContaining('no other unit can shoot in the same calculation')
  expect(refused(shoots(overwatch), shoots(side(unit('1'))))).toEqual([[], [reason]])
  expect(refused(shoots(side(unit('1'))), shoots(overwatch))).toEqual([[], [reason]])
  // A unit with its gun switched off makes no attacks in the phase, so it is no second shooter.
  const holding = { ...shoots(side(unit('1'))), excluded: { ranged: ['gun'], melee: [] } }
  expect(refused(holding, shoots(overwatch), fights(side(unit('1'))))).toEqual([[], [], []])
})
