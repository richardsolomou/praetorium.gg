import { expect, test } from 'vitest'
import { discoverCounts, type DiscoverRow } from './discoverCounts'

const row = (detachmentIds: string[], limit = 2000): DiscoverRow => ({
  source: 'community',
  catalogueId: 'orks',
  detachmentIds,
  loadout: { copies: [], units: [] },
  limit,
  disposition: null,
  points: null,
  problem: null,
  matches: () => true,
})
const rows = [row(['blitz']), row(['blitz', 'bully']), row(['bully'], 1000)]
const factions = new Map([['orks', { id: 'orks', detachments: [{ id: 'blitz' }, { id: 'bully' }] }]])

test('a choice counts the lists it would find beside the other filters, whatever else its own filter chose', () => {
  expect(discoverCounts(rows, { size: { in: ['2000'], out: [] }, detachment: { in: ['blitz'], out: [] } }, factions, 0).detachment).toEqual(
    {
      blitz: 2,
      bully: 1,
    },
  )
})

test('a choice beside others that must all be carried counts only the lists carrying them too', () => {
  expect(discoverCounts(rows, { detachment: { in: ['blitz'], out: [], all: true } }, factions, 0).detachment).toEqual({
    blitz: 2,
    bully: 1,
  })
})
