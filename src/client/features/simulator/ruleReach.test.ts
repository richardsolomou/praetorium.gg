import { expect, it } from 'vitest'
import type { CombatRuleEffect } from '../../../core/combatRules'
import { ruleReach } from './ruleReach'

const choice = (effect: Partial<CombatRuleEffect>) => ({ effects: [{ role: 'attacker' as const, phases: ['ranged' as const], ...effect }] })

it('says what a limit on targeting does at the distance set', () => {
  const limited = choice({ role: 'defender', options: { targetableWithin: 18 } })
  expect([undefined, 12, 18, 24].map((distance) => ruleReach(limited, distance, []))).toEqual([
    'no effect until you set a range',
    'no effect at 12"',
    'no effect at 18"',
    'no shooting at 24"',
  ])
})

it('says mortal wounds that come with a weapon’s attacks do nothing past its range, and nothing of any other rule', () => {
  const outcomes = [{ min: 5, max: 6, damage: { dice: 1, sides: 3 as const, bonus: 0 } }]
  const weapons = [
    { name: 'Siege cannon', range: 48 },
    { name: 'Lascannon', range: 60 },
  ]
  const wave = choice({ weapon: 'Siege cannon', mortalWounds: { timing: 'after', rolls: 1, outcomes, withAttacks: true } })
  const apart = choice({ mortalWounds: { timing: 'after', rolls: 1, outcomes } })
  expect([ruleReach(wave, 48, weapons), ruleReach(wave, 60, weapons), ruleReach(apart, 72, weapons)]).toEqual([
    undefined,
    'no effect at 60"',
    undefined,
  ])
})
