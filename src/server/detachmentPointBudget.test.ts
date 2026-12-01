import { expect, it } from 'vitest'
import { bookOf } from './catalogue.fixtures'
import { calculateRosterPrice } from '../shared/pricing'
import { vsRosterData } from '../shared/vsDataLegality'

const loaded = bookOf({
  selectionEntries: [{ id: 'unit', name: 'Unit', type: 'unit' }],
  sharedSelectionEntries: [
    {
      id: 'wrapper',
      name: 'Detachment',
      type: 'upgrade',
      selectionEntryGroups: [
        { id: 'choices', name: 'Detachment', selectionEntries: [{ id: 'anvil', name: 'Anvil Siege Force', type: 'upgrade' }] },
      ],
    },
  ],
})

it("allows the Detachment points the list's own rules version records for its battle size", () => {
  const recorded = {
    ...loaded,
    vsRoster: vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: { 'battle-size': { 'strike-force': { name: 'Strike Force', data: { points: 2_000, detachmentPoints: 1 } } } },
      },
      { books: {}, detachments: {}, units: {}, enhancements: {} },
      null,
      () => undefined,
    ),
  }
  const priced = calculateRosterPrice(
    { catalogueId: 'cat', detachmentIds: ['anvil'], disposition: null, limit: 2_000, units: [] },
    recorded,
    null,
  )
  expect(priced?.detachmentPointBudget).toBe(1)
})
