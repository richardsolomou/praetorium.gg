import { expect, test } from 'vitest'
import { winningListCounts, winningListFilters, type WinningListFacts } from './winningListCounts'

// A list carries every slug of its faction's family: here two rules versions of one faction.
const MARINES = ['marines', 'marines-old']
const list = (faction: readonly string[], placing: string): WinningListFacts => ({
  faction,
  detachment: [],
  unit: [],
  disposition: [],
  placing: [placing],
  players: ['small'],
  legality: ['legal'],
})
const lists = [list(MARINES, '1'), list(MARINES, '2'), list(['orks'], '1')]
const counts = (facets: Parameters<typeof winningListFilters>[0]) =>
  winningListCounts(lists, winningListFilters(facets, new Set([...MARINES, 'orks'])))

test('a faction counts its whole family under each rules version, and the other filters count beside it', () => {
  const chosen = counts({ faction: { in: ['marines-old'], out: [] }, placing: { in: ['1'], out: [] } })
  expect(chosen.faction).toEqual({ marines: 1, 'marines-old': 1, orks: 1 })
  expect(chosen.placing).toEqual({ '1': 1, '2': 1 })
})

test('while one rules version is excluded, choosing another of its family counts what choosing it would show', () => {
  const excluded = counts({ faction: { in: [], out: ['marines-old'] } })
  expect(excluded.placing).toEqual({ '1': 1 })
  // Choosing `marines` keeps `marines-old` excluded, which rules out the family; choosing `marines-old` lifts it.
  expect(excluded.faction).toEqual({ 'marines-old': 2, orks: 1 })
})
