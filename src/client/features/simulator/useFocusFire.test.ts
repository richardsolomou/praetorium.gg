import { expect, it } from 'vitest'
import { noExclusions } from '../../../core/combatMatchup'
import { focusFireOrderProblems } from '../../../core/combatFocusFire'
import { datasheetFixture } from '../../../core/datasheet.fixtures'
import { focusFireTurn, type NamedSide } from './useFocusFire'

const side = (name: string): NamedSide => ({
  name,
  snapshot: { sheet: datasheetFixture({}), models: 1, carriers: [] },
  rules: [],
  choices: {},
})
const turn = focusFireTurn(
  {
    first: side('First'),
    others: [
      { side: side('Fighter'), phases: 'melee', preferences: {} },
      { side: side('Both'), phases: 'both', preferences: {} },
    ],
    chosen: { mode: 'chosen' },
    excluded: { ...noExclusions(), ranged: ['gun'] },
    adjustments: { all: { commandReroll: 'hit', cover: true }, target: { commandReroll: true, save: 1 }, feelNoPain: 5 },
  },
  [{}, { mode: 'searched' }],
)

it('has every unit shoot in order before any fights, each in the phases it attacks in', () => {
  expect(turn.steps.map(({ phase }, at) => [turn.names[turn.attackers[at]!], phase])).toEqual([
    ['First', 'ranged'],
    ['Both', 'ranged'],
    ['First', 'melee'],
    ['Fighter', 'melee'],
    ['Both', 'melee'],
  ])
  expect(turn.steps.map(({ preferences }) => preferences.mode)).toEqual(['chosen', 'searched', 'chosen', undefined, 'searched'])
})

it('keeps attack modifiers and both Command Re-rolls with the first unit, and the defences against every unit', () => {
  const [first, both] = turn.steps
  expect(first!.adjustments.all).toEqual({ commandReroll: 'hit', cover: true })
  expect(both!.adjustments).toEqual({ target: { save: 1 }, feelNoPain: 5 })
  expect(focusFireOrderProblems(turn.steps)).toEqual([])
})
