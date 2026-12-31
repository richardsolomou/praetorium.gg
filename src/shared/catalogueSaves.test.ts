import { describe, expect, it } from 'vitest'
import { addGrantedInvulnerableSave } from './catalogue'

it('puts an invulnerable save a carried wargear gives its bearer before the base size', () => {
  const values = [
    { name: 'Sv', value: '2+' },
    { name: 'Base', value: '60mm' },
  ]
  const shield = { value: '4+', source: 'Ward shield', models: ['Walker'] }
  expect(addGrantedInvulnerableSave(values, [shield], 'Walker', [])).toEqual([
    { name: 'Sv', value: '2+' },
    { name: 'InSv', value: '4+', baseValue: '', modifiers: ['Ward shield'] },
    { name: 'Base', value: '60mm' },
  ])
})

describe('an invulnerable save a model is granted', () => {
  const armour = { name: 'Sv', value: '3+' }
  const printing = (save: string) => [armour, { name: 'InSv', value: save }]
  const ward = (value: string) => ({ value, source: 'Ward shield', models: ['Walker'] })

  it('beats the save a line prints only where it is better', () => {
    expect(addGrantedInvulnerableSave(printing('5+'), [ward('4+')], 'Walker', ['vs-model'])).toEqual([
      armour,
      { name: 'InSv', value: '4+', baseValue: '5+', modifiers: ['Ward shield'] },
    ])
    expect(addGrantedInvulnerableSave(printing('5+'), [ward('5+')], 'Walker', ['vs-model'])).toEqual(printing('5+'))
    expect(addGrantedInvulnerableSave(printing('5+'), [ward('6+')], 'Walker', ['vs-model'])).toEqual(printing('5+'))
  })

  it('is the model’s own, crediting nothing, where the datasheet writes it', () => {
    const written = { value: '4+', source: 'Invulnerable Save', models: ['Hound'] }
    expect(addGrantedInvulnerableSave([armour], [written], 'Hound', [])).toEqual(printing('4+'))
  })

  it('lands on the line standing for the VS Data models that hold it, past a save that is not theirs', () => {
    // The pilot's save is another model's of the same unit; the knight's is VS Data's, by the models that hold it.
    const pilots = { value: '5+', source: 'Force field', models: ['Pilot'], modelIds: ['vs-pilot'] }
    const theirs = {
      value: '4+',
      source: 'Ghostglaive',
      models: ['Wraithknight'],
      modelIds: ['vs-knight', 'vs-other-knight'],
    }
    expect(addGrantedInvulnerableSave([armour], [pilots, theirs], 'Pilot', ['vs-knight'])).toEqual([
      armour,
      { name: 'InSv', value: '4+', baseValue: '', modifiers: ['Ghostglaive'] },
    ])
  })

  it('credits an ability record whose name also describes a printed save', () => {
    const granted = { value: '4+', source: 'Invulnerable Save', sourceId: 'host.ward', modelIds: ['vs-model'] }
    expect(addGrantedInvulnerableSave(printing('5+'), [granted], 'Walker', ['vs-model'])).toEqual([
      armour,
      { name: 'InSv', value: '4+', baseValue: '5+', modifiers: ['Invulnerable Save'] },
    ])
  })
})
