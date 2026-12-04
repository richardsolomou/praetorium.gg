import { beforeEach, expect, it, vi } from 'vitest'
import type { RosterPointsMark } from '../core/rosterPointsMarks'
import { noticeRosterPointsChanges } from './rosterPointsNotices'

const priced = vi.hoisted(() => [] as string[])
/** Each rules version's prices revision now: `older` was corrected since its lists were marked, `steady` was not. */
const prices: Record<string, string> = { current: 'current-prices', older: 'older-corrected', steady: 'steady-prices', next: 'next-prices' }
vi.mock('./app', () => ({
  app: () => ({
    factionIndexFor: async () => ({
      revision: 'r1',
      factions: [
        { isDefault: true, edition: { id: 'current', status: 'released' } },
        { isDefault: false, edition: { id: 'older', status: 'released' } },
        { isDefault: false, edition: { id: 'steady', status: 'released' } },
        { isDefault: false, edition: { id: 'next', status: 'preview' } },
      ],
    }),
    pricesRevision: (catalogueId: string) => prices[catalogueId.split('~')[0]!] ?? prices.current!,
  }),
}))
vi.mock('./rosterPersistence', () => ({ rosterFromRow: (row: { id: string; catalogueId: string }) => ({ ...row, updatedAt: 1 }) }))
vi.mock('./rosterPrices', () => ({
  cachedRosterAssessmentsFor: async (rosters: { catalogueId: string }[]) => {
    priced.push(...rosters.map((roster) => roster.catalogueId))
    return rosters.map(() => ({ points: 1_000 }))
  },
}))

const list = (id: string, catalogueId: string) => ({ id, catalogueId, userId: 'u', name: id })
const mark = (rosterId: string, revision: string, points = 1_000, updatedAt = 1): RosterPointsMark => ({
  rosterId,
  userId: 'u',
  revision,
  updatedAt,
  points,
})

/** The marks store as `replace_roster_points_marks` keeps it, and each run's notices. */
function store(rows: ReturnType<typeof list>[], marks: RosterPointsMark[]) {
  const held = new Map(marks.map((stored) => [stored.rosterId, stored]))
  const repository = {
    pushRosters: async () => ({ rosters: rows, marks: [...held.values()], next: null }),
    replaceRosterPointsMarks: async (_revision: string, replaced: RosterPointsMark[]) =>
      replaced.flatMap((next) => {
        const previous = held.get(next.rosterId)
        held.set(next.rosterId, next)
        return previous ? [previous] : []
      }),
  }
  const run = async () => {
    let notices = 0
    await noticeRosterPointsChanges(repository as never, { notify: (sent) => (notices += sent.length) })
    return notices
  }
  return { held, run }
}

beforeEach(() => {
  priced.length = 0
})

it('reprices a list on an earlier rules version only once a correction moved its prices revision past its mark', async () => {
  const rows = [list('current', 'marines'), list('older', 'older~marines'), list('steady', 'steady~marines'), list('next', 'next~marines')]
  const { held, run } = store(rows, [mark('older', 'older-before'), mark('steady', 'steady-prices')])
  await run()
  expect({ priced, marks: [...held.values()].map(({ rosterId, revision }) => [rosterId, revision]) }).toEqual({
    priced: ['marines', 'older~marines', 'next~marines'],
    marks: [
      ['older', 'older-corrected'],
      ['steady', 'steady-prices'],
      ['current', 'current-prices'],
      ['next', 'next-prices'],
    ],
  })
})

it('reprices a list on an earlier rules version saved since its mark', async () => {
  const { run } = store([list('steady', 'steady~marines')], [mark('steady', 'steady-prices', 1_000, 0)])
  await run()
  expect(priced).toEqual(['steady~marines'])
})

it('tells a player once that a correction repriced their list on an earlier rules version', async () => {
  const { run } = store([list('older', 'older~marines')], [mark('older', 'older-before', 990)])
  expect([await run(), await run()]).toEqual([1, 0])
})

it('says nothing when a mark from before prices revisions holds the same total', async () => {
  const { run } = store([list('current', 'marines')], [mark('current', 'r0')])
  expect(await run()).toBe(0)
})
