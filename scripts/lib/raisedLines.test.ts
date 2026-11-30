import { expect, it } from 'vitest'
import type { CombatFacts } from '../../src/core/combatReading'
import type { CombatRuleEffect } from '../../src/core/combatRules'
import { raisedLines } from './raisedLines'

const line = (name: string, values: [string, string][]) => ({ name, values: values.map(([name, value]) => ({ name, value })) })
const captain = line('Captain', [
  ['M', '6"'],
  ['T', '4'],
  ['Sv', '3+'],
  ['W', '5'],
  ['Ld', '6+'],
  ['OC', '1'],
  ['InSv', '4+'],
  ['Base', '40mm'],
])
const knight = line('Knight', [
  ['M', '5"'],
  ['T', '5'],
  ['Sv', '2+'],
  ['W', '3'],
  ['Ld', '6+'],
  ['OC', '2'],
  ['Base', '40mm'],
])
const facts = (...effects: CombatRuleEffect[]): CombatFacts =>
  ({
    judging: {},
    readings: {},
    leaves: [
      { compiled: { choices: [{ label: 'always', effects }], defaultChoice: 0 }, legacy: [], legacyDefault: 0, roles: ['defender'] },
    ],
  }) as unknown as CombatFacts

it('reaches the raised line a wargear adding to its bearer’s Wounds gives', () => {
  const reached = raisedLines([captain], [facts({ role: 'defender', phases: ['ranged', 'melee'], wounds: 1, bearerOnly: true })])
  expect(reached.has('6"/4/3+/6/6+/1/4+/40mm')).toBe(true)
})

it('reaches the raised line a wargear adding to a characteristic no roll reads gives, as a banner’s OC', () => {
  const banner = {
    judging: {},
    readings: {},
    leaves: [
      {
        compiled: { choices: [], defaultChoice: 0 },
        shown: {
          choices: [
            {
              label: 'always',
              effects: [{ role: 'defender', phases: ['ranged', 'melee'], unitStat: { kind: 'objective-control', add: 1 } }],
            },
          ],
          defaultChoice: 0,
        },
        legacy: [],
        legacyDefault: 0,
        roles: ['defender'],
      },
    ],
  } as unknown as CombatFacts
  expect(raisedLines([knight], [banner]).has('5"/5/2+/3/6+/3/40mm')).toBe(true)
})

it('reaches no raised line where the carried wargear changes no characteristic', () => {
  expect(raisedLines([captain], [facts({ role: 'defender', phases: ['ranged', 'melee'], feelNoPain: 5 })]).size).toBe(0)
})
