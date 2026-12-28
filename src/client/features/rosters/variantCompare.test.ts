import { describe, expect, it } from 'vitest'
import type { ComparedUnit } from '../../../core/variantComparison'
import { rosterMarks } from './variantCompare'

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
})
