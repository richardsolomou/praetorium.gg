import { expect, it } from 'vitest'
import { modelNamedLines } from './modelNamedLines'

const line = (name: string, values: [string, string][]) => ({ name, values: values.map(([kind, value]) => ({ name: kind, value })) })
const veteran = (objectiveControl: string) =>
  [
    ['M', '6"'],
    ['T', '5'],
    ['Sv', '3+'],
    ['W', '2'],
    ['Ld', '6+'],
    ['OC', objectiveControl],
    ['Base', '32mm'],
  ] as [string, string][]
const unitLine = line('Ember Veterans', veteran('2'))

it('reaches a catalogue line named after one of the unit’s models from the one line every VS build prints', () =>
  expect(modelNamedLines([line('Ember Sergeant', veteran('2'))], [[unitLine], [unitLine]], ['Ember Veteran', 'Ember Sergeant'])).toContain(
    'characteristic:Ember Sergeant:6"/5/3+/2/6+/2/32mm',
  ))

it('leaves a model-named line unreached where a value differs', () =>
  expect(modelNamedLines([line('Ember Sergeant', veteran('3'))], [[unitLine]], ['Ember Veteran', 'Ember Sergeant']).size).toBe(0))

it('leaves a line unreached where no model of the unit has its name', () =>
  expect(modelNamedLines([line('Ember Champion', veteran('2'))], [[unitLine]], ['Ember Veteran', 'Ember Sergeant']).size).toBe(0))

it('leaves a model-named line unreached where a VS build prints more than one line', () =>
  expect(
    modelNamedLines(
      [line('Ember Sergeant', veteran('2'))],
      [[unitLine, line('Ember Sergeant', veteran('3'))]],
      ['Ember Veteran', 'Ember Sergeant'],
    ).size,
  ).toBe(0))
