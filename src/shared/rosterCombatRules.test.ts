import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { CombatRule } from '../core/combatRules'
import { textToken } from '../core/sourceText'
import { readableCombatant } from './rosterCombatRules'

const words = 'Each time a model in this unit makes an attack, re-roll a Hit roll of 1.'
const tokenFor = (value: string) =>
  textToken({ file: '000000aa', transform: 'plain', hash: createHash('sha256').update(value).digest('hex').slice(0, 16) })
const rule = (description: string, keywords: string[] = []): CombatRule => ({
  id: 'stratagem:reroll',
  name: 'Re-roll',
  source: '1 CP',
  description,
  scope: 'stratagem',
  phases: ['ranged'],
  keywords,
})

const readableRules = (rules: CombatRule[]) => readableCombatant({ rules, companions: [] }).rules

describe('rules the simulator can compile on a device without their words', () => {
  it('keeps a rule that carries its own words', () => {
    expect(readableRules([rule(words)])).toEqual([rule(words)])
  })

  it('leaves out a rule named by a token that nothing recorded', () => {
    expect(readableRules([rule(tokenFor(words))])).toEqual([])
  })

  it('keeps a rule named by a token whose reading the server recorded', () => {
    const placed = rule(tokenFor(words))
    const recorded: CombatRule = { ...placed, reading: { compiled: null, legacy: [], legacyDefault: 0, roles: ['attacker'] } }
    expect(readableRules([recorded])).toEqual([recorded])
  })
})
