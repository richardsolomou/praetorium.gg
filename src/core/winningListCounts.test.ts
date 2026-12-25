import { expect, test } from 'vitest'
import { listsOffering, winningListCounts, winningListFilters, type WinningListFacts } from './winningListCounts'

// A list carries every slug of its faction's family: here two rules versions of one faction.
const MARINES = ['marines', 'marines-old']
const list = (faction: readonly string[], record: string): WinningListFacts => ({
  faction,
  detachment: [],
  unit: [],
  disposition: [],
  record: [record],
  players: ['small'],
  legality: ['legal'],
})
const lists = [list(MARINES, 'undefeated'), list(MARINES, 'one-loss'), list(['orks'], 'undefeated')]
const counts = (facets: Parameters<typeof winningListFilters>[0]) =>
  winningListCounts(lists, winningListFilters(facets, new Set([...MARINES, 'orks'])))

test('a faction counts its whole family under each rules version, and the other filters count beside it', () => {
  const chosen = counts({ faction: { in: ['marines-old'], out: [] }, record: { in: ['undefeated'], out: [] } })
  expect(chosen.faction).toEqual({ marines: 1, 'marines-old': 1, orks: 1 })
  expect(chosen.record).toEqual({ undefeated: 1, 'one-loss': 1 })
})

test('while one rules version is excluded, choosing another of its family counts what choosing it would show', () => {
  const excluded = counts({ faction: { in: [], out: ['marines-old'] } })
  expect(excluded.record).toEqual({ undefeated: 1 })
  // Choosing `marines` keeps `marines-old` excluded, which rules out the family; choosing `marines-old` lifts it.
  expect(excluded.faction).toEqual({ 'marines-old': 2, orks: 1 })
})

test('a Detachment is read among the lists of the factions that offer it, beside the other filters', () => {
  const offeredBy = new Map([
    ['gladius', new Set(['marines'])],
    ['wreckas', new Set(['orks'])],
  ])
  const read = (facets: Parameters<typeof winningListFilters>[0]) =>
    listsOffering(lists, winningListFilters(facets, new Set([...MARINES, 'orks'])), offeredBy)
  expect(read({})).toEqual({ gladius: 2, wreckas: 1 })
  expect(read({ record: { in: ['one-loss'], out: [] } })).toEqual({ gladius: 1, wreckas: 0 })
})
