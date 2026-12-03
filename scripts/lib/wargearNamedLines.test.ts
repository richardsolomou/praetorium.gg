import { expect, it } from 'vitest'
import { wargearNamedLines } from './wargearNamedLines'

const line = (name: string, values: [string, string][]) => ({ name, values: values.map(([kind, value]) => ({ name: kind, value })) })
const fireblade = (wounds: string) =>
  [
    ['M', '6"'],
    ['T', '3'],
    ['Sv', '4+'],
    ['W', wounds],
    ['Ld', '7+'],
    ['OC', '1'],
  ] as [string, string][]
const named = line('Cadre Fireblade (Shield Drone)', [...fireblade('4'), ['InSv', '5+'], ['Base', '25mm']])

it('reaches a catalogue line named after its wargear from a VS build carrying it with the same values in any order', () =>
  expect(
    wargearNamedLines(
      [named],
      [{ pieces: ['shield-drone'], lines: [line('Cadre Fireblade', [...fireblade('4'), ['Base', '25mm'], ['InSv', '5+']])] }],
    ),
  ).toContain('characteristic:Cadre Fireblade (Shield Drone):6"/3/4+/4/7+/1/5+/25mm'))

it('leaves the line unreached where a value differs', () =>
  expect(
    wargearNamedLines(
      [named],
      [{ pieces: ['shield-drone'], lines: [line('Cadre Fireblade', [...fireblade('3'), ['InSv', '5+'], ['Base', '25mm']])] }],
    ).size,
  ).toBe(0))
