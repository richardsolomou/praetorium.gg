import { expect, it } from 'vitest'
import { formatCombatValue } from './CombatValue'

const result = { meanDamage: 2.345, meanKills: 1.234, wipe: 0.1234 }

it.each([
  { value: 'expected wounds with two decimal places', of: result, outcome: 'meanDamage', shown: '2.35' },
  { value: 'destruction probability as a percentage', of: result, outcome: 'wipe', shown: '12.3%' },
  { value: 'a calculated zero', of: { ...result, meanDamage: 0 }, outcome: 'meanDamage', shown: '0.00' },
  { value: 'a missing estimate as a dash', of: undefined, outcome: 'meanDamage', shown: '—' },
] as const)('shows $value', ({ of, outcome, shown }) => {
  expect(formatCombatValue(of, outcome)).toBe(shown)
})
