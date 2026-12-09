import { expect, test } from 'vitest'
import { winningListCounts, type WinningListFacts } from './winningListCounts'

const list = (faction: string, placing: string): WinningListFacts => ({
  faction: [faction],
  detachment: [],
  unit: [],
  disposition: [],
  placing: [placing],
  players: ['small'],
  legality: ['legal'],
})
// Two rules versions of one faction share a family; a list belongs to the family, a choice names a version's slug.
const families = new Map([
  ['marines', 'marines-family'],
  ['marines-old', 'marines-family'],
  ['orks', 'orks-family'],
])

test('a faction counts its whole family under each rules version, and the other filters count beside it', () => {
  const lists = [list('marines-family', '1'), list('marines-family', '2'), list('orks-family', '1')]
  const chosen = winningListCounts(lists, { faction: { in: ['marines-old'], out: [] }, placing: { in: ['1'], out: [] } }, families)
  expect(chosen.faction).toEqual({ marines: 1, 'marines-old': 1, orks: 1 })
  expect(chosen.placing).toEqual({ '1': 1, '2': 1 })
  // Ruling out one version rules out its family, and the excluded version still counts what choosing it would show.
  const excluded = winningListCounts(lists, { faction: { in: [], out: ['marines'] } }, families)
  expect(excluded.placing).toEqual({ '1': 1 })
  expect(excluded.faction).toEqual({ marines: 2, 'marines-old': 2, orks: 1 })
})
