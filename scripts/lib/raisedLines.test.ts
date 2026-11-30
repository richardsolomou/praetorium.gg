import { expect, it } from 'vitest'
import { raisedLines, reachesRaised } from './raisedLines'

type Value = { name: string; value: string; baseValue?: string }
const line = (name: string, values: Value[]) => ({ name, values })
const v = (name: string, value: string, baseValue?: string): Value => ({ name, value, ...(baseValue ? { baseValue } : {}) })
const stats = (w: string, oc = '1') => [v('M', '6"'), v('T', '4'), v('W', w), v('OC', oc), v('InSv', '4+'), v('Base', '40mm')]
const captain = line('Captain', stats('5'))
const knight = line('Knight', [v('M', '5"'), v('T', '5'), v('W', '3'), v('OC', '2'), v('Base', '40mm')])
const shield = { change: { kind: 'wounds' as const, add: 1, bearerOnly: true as const }, pieces: ['Relic Shield'] }

it('reaches the line a wargear adding to its bearer’s Wounds raises', () => {
  expect(reachesRaised(raisedLines([captain], [shield]), line('Captain (Relic Shield)', stats('6')))).toBe(true)
})

it('reaches the line a wargear adding to the unit’s OC raises', () => {
  const banner = { change: { kind: 'objective-control' as const, add: 1 }, pieces: ['Banner'] }
  const bannered = line('Knight (Banner)', [v('M', '5"'), v('T', '5'), v('W', '3'), v('OC', '3'), v('Base', '40mm')])
  expect(reachesRaised(raisedLines([knight], [banner]), bannered)).toBe(true)
})

it('raises a line the sheet already prints raised from its printed value, not again', () => {
  const printed = line('Captain', [v('M', '6"'), v('T', '4'), v('W', '6', '5'), v('OC', '1'), v('InSv', '4+'), v('Base', '40mm')])
  expect(reachesRaised(raisedLines([printed], [shield]), line('Captain (Relic Shield)', stats('6')))).toBe(true)
})

it('reaches no line where the carried wargear changes no characteristic', () => {
  expect(reachesRaised(raisedLines([captain], []), line('Captain (Relic Shield)', stats('6')))).toBe(false)
})

it('reaches no other model’s line, however alike its values', () => {
  expect(reachesRaised(raisedLines([captain], [shield]), line('Lieutenant', stats('6')))).toBe(false)
})

it('raises no line of a model that cannot bear the wargear', () => {
  const sergeant = line('Terminator Sergeant', stats('3'))
  const stormShield = { ...shield, pieces: ['Storm Shield'], bears: (model: string) => model === 'Terminator' }
  expect(reachesRaised(raisedLines([sergeant], [stormShield]), line('Terminator Sergeant (Storm Shield)', stats('4')))).toBe(false)
})

it('reaches no line printed apart for another piece of wargear', () => {
  expect(reachesRaised(raisedLines([captain], [shield]), line('Captain (Storm Bolter)', stats('6')))).toBe(false)
})
