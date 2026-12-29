import { expect, it } from 'vitest'
import { isElimination } from './EliminationLeague'

it('reads a league saved on the device before list elimination existed as a round robin', () => {
  const saved = JSON.parse('{"published":true,"fixtures":[]}') as { elimination: unknown }
  expect(isElimination(saved)).toBe(false)
  expect(isElimination({ elimination: { listsEach: 2 } })).toBe(true)
})
