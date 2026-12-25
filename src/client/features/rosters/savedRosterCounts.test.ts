import { expect, test } from 'vitest'
import { savedRosterCounts, type SavedRosterCountRow } from './savedRosterCounts'

const roster = (faction: string, limit: number, assessment?: SavedRosterCountRow['assessment']): SavedRosterCountRow => ({
  faction,
  detachmentIds: [],
  size: String(limit),
  assessment,
})

test('while legality is chosen, a filter whose count could include a list not yet priced shows no count', () => {
  const legalOrks = { faction: { in: ['orks'], out: [] }, legality: { in: ['legal'], out: [] } }
  const rosters = [
    roster('orks', 2000, { points: 1990, problem: null }),
    roster('orks', 1000, { points: 1100, problem: 'over-limit' }),
    // Only the lists the other filters keep are priced, so this one waits.
    roster('necrons', 2000),
  ]
  const counts = savedRosterCounts(rosters, legalOrks)
  expect(counts.faction).toBeUndefined()
  expect(counts.size).toEqual({ '2000': 1 })
  expect(counts.legality).toEqual({ legal: 1, 'over-limit': 1 })

  rosters[2] = roster('necrons', 2000, { points: 2000, problem: null })
  expect(savedRosterCounts(rosters, legalOrks).faction).toEqual({ orks: 1, necrons: 1 })
})

test('a list that cannot be priced counts under no points band, not as one still loading', () => {
  const rosters = [roster('orks', 2000, { points: 1990, problem: null }), roster('orks', 2000, { points: null, problem: null })]
  const counts = savedRosterCounts(rosters, { points: { in: [], out: ['2000-plus'] } })
  expect(counts.points).toEqual({ '1500-1999': 1 })
  expect(counts.size).toEqual({ '2000': 2 })
})
