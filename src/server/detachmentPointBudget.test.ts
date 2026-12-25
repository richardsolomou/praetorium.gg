import { expect, it } from 'vitest'
import { bookOf, detachmentWrapper, testVsRoster } from './catalogue.fixtures'
import { calculateRosterPrice } from '../shared/pricing'

const loaded = bookOf({
  selectionEntries: [{ id: 'unit', name: 'Unit', type: 'unit' }],
  sharedSelectionEntries: [detachmentWrapper([{ id: 'anvil', name: 'Anvil Siege Force' }])],
})

it("allows the Detachment points the list's own rules version records for its battle size", () => {
  const recorded = {
    ...loaded,
    vsRoster: testVsRoster({
      definitions: { 'battle-size': { 'strike-force': { name: 'Strike Force', data: { points: 2_000, detachmentPoints: 1 } } } },
    }),
  }
  const priced = calculateRosterPrice(
    { catalogueId: 'cat', detachmentIds: ['anvil'], disposition: null, limit: 2_000, units: [] },
    recorded,
    null,
  )
  expect(priced?.detachmentPointBudget).toBe(1)
})
