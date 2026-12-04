import { describe, expect, it } from 'vitest'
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

describe('an invulnerable save a model is granted', () => {
  const armour = { name: 'Sv', value: '3+' }
  const printing = (save: string) => [armour, { name: 'InSv', value: save }]
  const ward = (value: string) => ({ value, source: 'Ward shield', originIds: [], models: ['Walker'] })
  const vsLine = (saved = true) => ({ id: 'walker-line', vs: { models: null, saved } })

  it('leaves the save a line prints where no VS Data line stands for it', () => {
    const values = printing('5+')
    expect(addGrantedInvulnerableSave(values, [], [ward('4+')], 'Walker')).toEqual(values)
  })

  it('beats the save a VS pick’s line prints only where it is better', () => {
    expect(addGrantedInvulnerableSave(printing('5+'), [], [ward('4+')], 'Walker', vsLine())).toEqual([
      armour,
      { name: 'InSv', value: '4+', baseValue: '5+', modifiers: ['Ward shield'] },
    ])
    expect(addGrantedInvulnerableSave(printing('5+'), [], [ward('5+')], 'Walker', vsLine())).toEqual(printing('5+'))
  })

  it('puts the datasheet’s own written save on its models, but not on one whose VS Data line prints none', () => {
    const written = { value: '4+', source: 'Invulnerable Save', originIds: ['squad'] }
    expect(addGrantedInvulnerableSave([armour], ['squad'], [written], 'Hound')).toEqual(printing('4+'))
    expect(addGrantedInvulnerableSave([armour], ['squad'], [written], 'Hound', vsLine())).toEqual(printing('4+'))
    expect(addGrantedInvulnerableSave([armour], ['squad'], [written], 'Hound', vsLine(false))).toEqual([armour])
  })

  it('lands on the catalogue’s own line for its bearers alone', () => {
    const mistshield = { value: '4+', source: 'Mistshield', originIds: [], profileIds: ['bearer-line'] }
    expect(addGrantedInvulnerableSave([armour], [], [mistshield], 'Felarch', { id: 'bearer-line', vs: null })).toEqual([
      armour,
      { name: 'InSv', value: '4+', baseValue: '', modifiers: ['Mistshield'] },
    ])
    expect(addGrantedInvulnerableSave([armour], [], [mistshield], 'Felarch')).toEqual([armour])
  })

  it('lands on the line standing for the VS Data models that hold it, past a save that is not theirs', () => {
    const elsewhere = { value: '5+', source: 'Force field', originIds: ['tank'] }
    const theirs = { value: '4+', source: 'Ghostglaive', originIds: [], modelIds: ['vs-knight', 'vs-other-knight'] }
    const line = { id: 'knight-line', vs: { models: ['vs-knight'], saved: true } }
    expect(addGrantedInvulnerableSave([armour], [], [elsewhere, theirs], 'Knight with Glaive', line)).toEqual([
      armour,
      { name: 'InSv', value: '4+', baseValue: '', modifiers: ['Ghostglaive'] },
    ])
  })
})
