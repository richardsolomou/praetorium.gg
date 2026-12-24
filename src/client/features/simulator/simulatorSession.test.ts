import { expect, it } from 'vitest'
import { linkableState, type SessionSide, type SessionState } from './simulatorSession'

const side: SessionSide = { catalogueId: 'book', pick: { entryId: 'unit' }, rules: {} }
const state: SessionState = { v: 1, sides: [side, side], swapped: false }

it('leaves attackers still to choose out of the link, and says nothing of them when none is chosen', () => {
  const empty = { side: null, phases: 'both' as const }
  expect(linkableState({ ...state, others: [empty, { side, phases: 'melee' }] })).toEqual({ ...state, others: [{ side, phases: 'melee' }] })
  expect(JSON.stringify(linkableState({ ...state, others: [empty] }))).toBe(JSON.stringify(state))
})

it('makes no link while an added attacker comes from a roster only this simulator holds', () => {
  const local: SessionSide = { ...side, roster: { local: 'Pasted', pickIndex: 0 } }
  expect(linkableState({ ...state, others: [{ side: local, phases: 'both' }] })).toBeNull()
})
