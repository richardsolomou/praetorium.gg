import { expect, it } from 'vitest'
import { activeCombatRules, combatRuleNotCalculated, unreadStoredCombatText } from '../core/combatRules'
import { datasheetFixture } from '../core/datasheet.fixtures'
import { preferenceBook } from '../server/combatPreferences.fixtures'
import { FreezeRefused, frozenCombatants, frozenCombatIn } from './frozenCombat'

const roster = {
  catalogueId: 'cat',
  detachmentIds: [],
  picks: [{ entryId: 'squad' }, { entryId: 'leader', attachedTo: 0 }, { entryId: 'support', attachedTo: 0 }],
}

it('freezes nothing of a list it can’t project whole', () => {
  expect(() => frozenCombatIn(preferenceBook(true), null, { ...roster, picks: [...roster.picks, { entryId: 'missing' }] })).toThrow(
    FreezeRefused,
  )
})

it('reads a unit a stored freeze holds as unavailable as no unit', () => {
  expect(frozenCombatants({ table: [], units: {}, unavailable: ['0:0'] }, [{ entryId: 'retired' }], [0], [])).toEqual([null])
})

it('preserves the words of a frozen rule without calculating it, even with an old selection', () => {
  const description = 'Each time a model in this unit makes an attack, add 1 to the Hit roll.'
  const stored = JSON.stringify({
    selected: datasheetFixture({}),
    rules: [{ id: 'drill', name: 'Training drill', source: 'Squad', scope: 'unit', description }],
    companions: [],
  })
  const [unit] = frozenCombatants({ table: [], units: { '0:0': stored } }, [{ entryId: 'squad' }], [0], [])!
  const [rule] = unit!.rules
  expect(unreadStoredCombatText(rule!)).toBe(description)
  expect(combatRuleNotCalculated(rule!, ['attacker'])).toBe(true)
  expect(activeCombatRules(unit!.rules, { 'Squad:Training drill': 1 })).toEqual([])
})
