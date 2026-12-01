import { expect, it } from 'vitest'
import { addGrantedInvulnerableSave } from './catalogue'

it('puts an invulnerable save a carried wargear gives its bearer before the base size', () => {
  const values = [
    { name: 'Sv', value: '2+' },
    { name: 'Base', value: '60mm' },
  ]
  const shield = { value: '4+', source: 'Ward shield', originIds: [], models: ['Walker'] }
  expect(addGrantedInvulnerableSave(values, [], [shield], 'Walker')).toEqual([
    { name: 'Sv', value: '2+' },
    { name: 'InSv', value: '4+', baseValue: '', modifiers: ['Ward shield'] },
    { name: 'Base', value: '60mm' },
  ])
})
