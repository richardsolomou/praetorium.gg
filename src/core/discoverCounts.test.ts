import { expect, test } from 'vitest'
import { discoverCounts, type DiscoverRow } from './discoverCounts'

const row = (detachmentIds: string[], limit = 2000): DiscoverRow => ({
  source: 'community',
  catalogueId: 'orks',
  detachmentIds,
  units: [],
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

test('beside a chosen Detachment, others have a share within one faction and none across several', () => {
  const lists = [row(['blitz']), ...Array.from({ length: 3 }, () => ({ ...row(['cadre']), catalogueId: 'tau' }))]
  const both = new Map([...factions, ['tau', { id: 'tau', detachments: [{ id: 'cadre' }] }]])
  const under = (faction: string[]) =>
    discoverCounts(lists, { faction: { in: faction, out: [] }, detachment: { in: ['blitz'], out: [], all: true } }, both, 0)
  expect(under(['orks']).outOf?.detachment).toBe(1)
  expect(under(['orks', 'tau']).detachment).toEqual({ blitz: 1, cadre: 3 })
  expect(under(['orks', 'tau']).outOf?.detachment).toBeUndefined()
})

test('a unit an army lists once is counted, and found, by any entry ID its lists hold it under', () => {
  const fielding = (entryId: string) => ({
    ...row([]),
    units: [{ entryId, models: 3, wargear: {}, enhancements: [], unit: 0 }],
  })
  const lists = [fielding('grinder'), fielding('old-grinder'), fielding('nobz')]
  const book = new Map([['orks', { id: 'orks', listedAs: { 'old-grinder': 'grinder' } }]])
  const unitCounts = (chosen: string) => discoverCounts(lists, { unit: { in: [chosen], out: [] } }, book, 0)
  expect([unitCounts('grinder'), unitCounts('old-grinder')].map(({ unit, size }) => ({ unit, found: size!['2000'] }))).toEqual([
    { unit: { grinder: 2, 'old-grinder': 2, nobz: 1 }, found: 2 },
    { unit: { grinder: 2, 'old-grinder': 2, nobz: 1 }, found: 2 },
  ])
})

test("a battle's army not priced yet stays out of what units are shared by, and in what factions are", () => {
  const boyz = [{ entryId: 'boyz', models: 10, wargear: {}, enhancements: [], unit: 0 }]
  const priced: DiscoverRow = { ...row([]), source: 'played', units: boyz, points: 80 }
  const { unit, outOf } = discoverCounts([priced, { ...row([]), source: 'played' }], {}, factions, 0)
  expect([unit, outOf?.unit, outOf?.faction]).toEqual([{ boyz: 1 }, 1, 2])
})
