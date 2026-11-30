import { expect, it } from 'vitest'
import { raisedLines, reachesRaised } from './raisedLines'

type Value = { name: string; value: string; baseValue?: string }
const line = (name: string, values: Value[]) => ({ name, values })
const v = (name: string, value: string, baseValue?: string): Value => ({ name, value, ...(baseValue ? { baseValue } : {}) })
const captain = line('Captain', [v('M', '6"'), v('T', '4'), v('W', '5'), v('OC', '1'), v('InSv', '4+'), v('Base', '40mm')])
const knight = line('Knight', [v('M', '5"'), v('T', '5'), v('W', '3'), v('OC', '2'), v('Base', '40mm')])
const shielded = line('Captain (Relic Shield)', [v('M', '6"'), v('T', '4'), v('W', '6'), v('OC', '1'), v('InSv', '4+'), v('Base', '40mm')])

it('reaches the line a wargear adding to its bearer’s Wounds raises', () => {
  expect(reachesRaised(raisedLines([captain], [{ kind: 'wounds', add: 1, bearerOnly: true }]), shielded)).toBe(true)
})

it('reaches the line a wargear adding to the unit’s OC raises', () => {
  const bannered = line('Knight (Banner)', [v('M', '5"'), v('T', '5'), v('W', '3'), v('OC', '3'), v('Base', '40mm')])
  expect(reachesRaised(raisedLines([knight], [{ kind: 'objective-control', add: 1 }]), bannered)).toBe(true)
})

it('raises a line the sheet already prints raised from its printed value, not again', () => {
  const printed = line('Captain', [v('M', '6"'), v('T', '4'), v('W', '6', '5'), v('OC', '1'), v('InSv', '4+'), v('Base', '40mm')])
  expect(reachesRaised(raisedLines([printed], [{ kind: 'wounds', add: 1, bearerOnly: true }]), shielded)).toBe(true)
})

it('reaches no line where the carried wargear changes no characteristic', () => {
  expect(reachesRaised(raisedLines([captain], []), shielded)).toBe(false)
})

it('reaches no other model’s line, however alike its values', () => {
  const other = line('Lieutenant', [v('M', '6"'), v('T', '4'), v('W', '6'), v('OC', '1'), v('InSv', '4+'), v('Base', '40mm')])
  expect(reachesRaised(raisedLines([captain], [{ kind: 'wounds', add: 1, bearerOnly: true }]), other)).toBe(false)
})
