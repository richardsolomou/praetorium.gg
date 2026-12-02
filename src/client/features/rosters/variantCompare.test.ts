import { describe, expect, it } from 'vitest'
import type { ComparedUnit } from '../../../core/variantComparison'
import { heldMarks, rosterMarks } from './variantCompare'

const unit = (position: number, models: number): ComparedUnit => ({
  models,
  points: models * 10,
  wargear: [],
  warlord: false,
  enhancement: null,
  upgrades: [],
  joins: null,
  rides: null,
  position,
})
const datasheets = [{ datasheet: ':warriors', name: 'Necron Warriors', group: 'battleline' as const }]

describe('marking the open list against another', () => {
  it("puts each mark on the editor's key for the unit, not on its position", () => {
    const { byKey } = rosterMarks(datasheets, { ':warriors': [unit(0, 10), unit(1, 20)] }, { ':warriors': [unit(0, 10)] }, [7, 3])
    expect([...byKey]).toEqual([[3, { mark: 'added' }]])
  })

  it('keeps a held mark off a unit that took its key in a list taken in from another tab', () => {
    const marks = { byKey: new Map([[0, { mark: 'added' as const }]]), removed: [] }
    // A 20-model squad at key 0 was marked; the other tab removed it, and the 10-model squad behind it now holds key 0.
    const then = new Map([
      [0, 'warriors:20'],
      [1, 'warriors:10'],
    ])
    expect([...heldMarks(marks, then, new Map([[0, 'warriors:10']])).byKey]).toEqual([])
    expect([...heldMarks(marks, then, new Map([[0, 'warriors:20']])).byKey]).toEqual([[0, { mark: 'added' }]])
  })
})
