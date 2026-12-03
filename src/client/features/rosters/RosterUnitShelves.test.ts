import { expect, it } from 'vitest'
import { rosterCards } from './RosterUnitShelves'

type Units = Parameters<typeof rosterCards>[1]
const squad = { key: 1, entryId: 'squad', name: 'Squad', group: 'infantry', toggles: [], size: { models: 5 }, attachment: null }
const units = [squad] as unknown as Units
const picks = [
  { key: 10, entryId: 'retired' },
  { key: 11, entryId: 'squad' },
]
const errors = [{ entryId: 'retired', entryName: 'Retired Squad' }]

it('draws a saved unit the price could not build, named as the price names it', () => {
  expect(rosterCards(undefined, units, picks, errors).map((card) => card.name)).toContain('Retired Squad')
})

it('gives a priced unit after it the card of its own pick', () => {
  expect(rosterCards(undefined, units, picks, errors).find((card) => card.name === 'Squad')?.key).toBe(11)
})

it('draws no card for a pick the price has not answered yet', () => {
  expect(rosterCards(undefined, units, picks, null)).toHaveLength(1)
})

it('marks the card of a saved unit the price could not build as unavailable', () => {
  expect(rosterCards(undefined, units, picks, errors)[0]?.unavailable).toBe(true)
})
