import { expect, it } from 'vitest'
import type { CombatantSnapshot } from '../../../core/combatMatchup'
import type { CombatRetaliation } from '../../../core/combatRetaliation'
import { retaliationLines } from './retaliationLines'

const unit = (models: number) => ({ models, companions: [] }) as unknown as CombatantSnapshot
const back = (rule: string, meanDamage: number, meanKills: number): CombatRetaliation => ({
  rule,
  when: 'after-attacker',
  result: { damage: [], kills: [], meanDamage, meanKills, wipe: 0 },
})

it('says what the attackers lose on average and what a fight that destroys nothing counts as', () => {
  expect(retaliationLines([back('Death Visions of Sanguinius', 1.671, 0.629)], unit(1))).toEqual([
    {
      rule: 'Death Visions of Sanguinius',
      text: 'attackers lose 1.67 avg. wounds · 0.63 avg. models. Counts 0 when it survives.',
    },
  ])
  expect(retaliationLines([back('Malevolent Souls', 0.72, 0.36)], unit(5))[0]!.text).toContain('Counts 0 when no model falls.')
})

it('leaves out a rule that takes nothing back, and says why one isn’t calculated', () =>
  expect(retaliationLines([back('Ecstatic Death', 0.001, 0), { rule: 'Dedication to Duty', error: 'Why.' }], unit(1))).toEqual([
    { rule: 'Dedication to Duty', text: 'not calculated. Why.' },
  ]))
