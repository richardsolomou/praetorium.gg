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
      { id: 'blade', name: 'Blade', type: 'Melee Weapons', count: 1, values: values({ A: '2', WS: '3+', S: '4', AP: '0', D: damage }) },
    ],
  }),
  models: 1,
  carriers: [
    {
      name: 'Unit',
      models: 1,
      weapons: [
        { name: 'Gun', count: 1, profileIds: ['gun'] },
        { name: 'Blade', count: 1, profileIds: ['blade'] },
      ],
    },
  ],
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

it.each([undefined, 'phase', 'turn'] as const)('refuses to carry a defensive Stratagem with card duration %s', (duration) => {
  const rule = { ...stratagem('defender'), stratagem: { duration, target: 'friendly' } } as const
  const defender = side(unit('1'), [rule])
  const attacks = [shoots(side(unit('1'))), shoots(side(unit('2')))]
  const { refusals, request } = focusFireSequence(defender, attacks)
  expect(refusals).toEqual([[], [expect.stringContaining('whether Hold Fast still applies')]])
  expect(request?.steps?.inputs.map((input) => input.target.groups[0]?.invulnerable)).toEqual([4])
  expect(focusFireSequence(defender, attacks.slice(0, 1)).refusals).toEqual([[]])
})

it('refuses to carry a defensive effect with a typed endpoint across phases', () => {
  const rule = stratagem('defender')
  const choice = rule.reading!.compiled!.choices[0]!
  choice.effects = choice.effects.map((effect) => ({ ...effect, phases: ['ranged', 'melee'], lasts: 'next-own-command-phase' }))
  rule.stratagem = { target: 'friendly' }
  const attacks = [shoots(side(unit('1'))), fights(side(unit('2')))]
  const { refusals, request } = focusFireSequence(side(unit('1'), [rule]), attacks)
  expect(refusals).toEqual([[], [expect.stringContaining('whether Hold Fast still applies')]])
  expect(request?.steps?.inputs).toHaveLength(1)
})

it('carries a typed defence only while a complete friendly use still covers every attacker', () => {
  const defenderWith = (target: CombatRule['stratagem'], lasts: 'phase' | 'turn' | null) => {
    const rule = stratagem('defender')
    const choice = rule.reading!.compiled!.choices[0]!
    const effect = choice.effects[0]!
    choice.effects = [
      { ...effect, allAttackers: true, phases: ['ranged'], lasts },
      { ...effect, allAttackers: true, phases: ['melee'], lasts },
    ]
    return side(unit('1'), [{ ...rule, stratagem: target }])
  }
  const first = shoots(side(unit('1')))
  const next = side(unit('2'))
  const friendly = { target: 'friendly', duration: 'turn' } as const
  const length = (defender: FocusFireSide, second: FocusFireStep) =>
    focusFireSequence(defender, [first, second]).request?.steps?.inputs.length
  expect(length(defenderWith(friendly, 'phase'), shoots(next))).toBe(2)
  expect(length(defenderWith(friendly, 'phase'), fights(next))).toBe(1)
  expect(length(defenderWith(friendly, 'turn'), fights(next))).toBe(2)
  expect(length(defenderWith(friendly, null), shoots(next))).toBe(1)
  expect(length(defenderWith({ ...friendly, targetIncomplete: true }, 'turn'), shoots(next))).toBe(1)
  expect(length(defenderWith({ ...friendly, target: 'enemy' }, 'turn'), shoots(next))).toBe(1)
  const selectionOnly = { target: 'friendly', targetIncomplete: true, targetSelectionOnly: true } as const
  expect(length(defenderWith(selectionOnly, 'phase'), shoots(next))).toBe(2)
  expect(length(defenderWith(selectionOnly, 'phase'), fights(next))).toBe(1)
  expect(length(defenderWith(selectionOnly, null), shoots(next))).toBe(1)
  const triggeringEnemy = stratagem('defender')
  triggeringEnemy.stratagem = { ...selectionOnly, duration: 'phase' }
  expect(length(side(unit('1'), [triggeringEnemy]), shoots(next))).toBe(1)
})

it('counts only steps in phases the defensive Stratagem affects', () => {
  const rule = stratagem('defender')
  const attacker = side(unit('1'))
  const { refusals, request } = focusFireSequence(side(unit('1'), [rule]), [shoots(attacker), fights(attacker)])
  expect(refusals).toEqual([[], []])
  expect(request?.steps?.inputs).toHaveLength(2)
})

it('skips an empty shooting step before the first attacker a defensive Stratagem can affect', () => {
  const defender = side(unit('1'), [stratagem('defender')])
  const armed = unit('1')
  const melee = {
    ...armed,
    sheet: { ...armed.sheet, profiles: armed.sheet.profiles.filter(({ id }) => id !== 'gun') },
    carriers: [{ name: 'Unit', models: 1, weapons: [{ name: 'Blade', count: 1, profileIds: ['blade'] }] }],
  }
  const { refusals, request } = focusFireSequence(defender, [shoots(side(melee)), shoots(side(unit('1')))])
  expect(refusals).toEqual([[], []])
  expect(request?.steps?.inputs.map((input) => input.weapons.length)).toEqual([0, 1])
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
