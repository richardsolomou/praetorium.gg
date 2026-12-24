import { beforeEach, expect, it, vi } from 'vitest'
import type { RosterPointsMark } from '../core/rosterPointsMarks'
import { noticeRosterPointsChanges } from './rosterPointsNotices'
import { rosterRow } from './rosterPersistence'

const priced = vi.hoisted(() => [] as string[])
/** What every list prices at now. */
const pricing = vi.hoisted(() => ({ points: 1_000 }))
/** Each rules version's prices revision now: `older` was corrected since its lists were marked, `steady` was not. */
const prices: Record<string, string> = { current: 'current-prices', older: 'older-corrected', steady: 'steady-prices', next: 'next-prices' }
vi.mock('./app', () => ({
  app: () => ({
    factionIndexFor: async () => ({
      revision: 'r1',
      factions: [
        { id: 'marines', isDefault: true, edition: { id: 'current', status: 'released' } },
        { id: 'older~marines', isDefault: false, edition: { id: 'older', status: 'released' } },
        { id: 'steady~marines', isDefault: false, edition: { id: 'steady', status: 'released' } },
        { id: 'next~marines', isDefault: false, edition: { id: 'next', status: 'preview' } },
      ],
    }),
    pricesRevision: (catalogueId: string) => prices[catalogueId.split('~')[0]!] ?? prices.current!,
  }),
}))
vi.mock('./rosterPrices', () => ({
  cachedRosterAssessmentsFor: async (rosters: { catalogueId: string }[]) => {
    priced.push(...rosters.map((roster) => roster.catalogueId))
    return rosters.map(() => ({ points: pricing.points }))
  },
}))

/** A stored row as `push_rosters` returns it, so the job reads it through the real `rosterFromRow`. */
const list = (id: string, catalogueId: string, picks: { entryId: string }[] = []) => ({
  ...rosterRow({ detachmentIds: [], picks, prep: null, printedDefaults: true }),
  id,
  userId: 'u',
  name: id,
  automaticName: false,
  catalogueId,
  disposition: null,
  limit: 2_000,
  pointsBudget: null,
  locked: false,
  archived: false,
  visibility: 'private',
  source: 'editable',
  createdAt: 1,
  updatedAt: 1,
})
const mark = (rosterId: string, revision: string, points = 1_000, updatedAt = 1): RosterPointsMark => ({
  rosterId,
  userId: 'u',
  revision,
  updatedAt,
  points,
})

/** The marks store as `replace_roster_points_marks` keeps it, rollback guard included, and each run's notices. */
function store(rows: ReturnType<typeof list>[], marks: RosterPointsMark[]) {
  const held = new Map(marks.map((stored) => [stored.rosterId, stored]))
  const runs: string[] = []
  const stored: string[][] = []
  const repository = {
    pushRosters: async () => ({ rosters: rows, marks: [...held.values()], next: null }),
    replaceRosterPointsMarks: async (revision: string, replaced: RosterPointsMark[]) => {
      // As `newestPointsRevision`: a revision a newer one replaced stores nothing.
      if (runs.at(-1) !== revision && runs.includes(revision)) return []
      if (runs.at(-1) !== revision) runs.push(revision)
      stored.push(replaced.map(({ rosterId }) => rosterId))
      return replaced.flatMap((next) => {
        const previous = held.get(next.rosterId)
        held.set(next.rosterId, next)
        return previous ? [previous] : []
      })
    },
  }
  const run = async () => {
    let notices = 0
    await noticeRosterPointsChanges(repository as never, { notify: (sent) => (notices += sent.length) })
    return notices
  }
  return { held, stored, run }
}

beforeEach(() => {
  priced.length = 0
  pricing.points = 1_000
  prices.older = 'older-corrected'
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

it('leaves a list holding an ID a map moves to the rewrite, so it sends no false notice', async () => {
  // A Marine codex datasheet ID retired-ids.json replaces.
  const { held, run } = store(
    [list('stale', 'marines', [{ entryId: 'profile-unit-4eef-e313-1eea-94a6-d358-df4a-1c2f-4bff' }])],
    [mark('stale', 'r0', 990)],
  )
  expect([await run(), [...held.values()]]).toEqual([0, [mark('stale', 'r0', 990)]])
})

it('says nothing when a mark from before prices revisions holds the same total', async () => {
  const { run } = store([list('current', 'marines')], [mark('current', 'r0')])
  expect(await run()).toBe(0)
})

it('sends no notice when a rollback restores the prices a correction replaced', async () => {
  const { run } = store([list('older', 'older~marines')], [])
  prices.older = 'older-before'
  const before = await run()
  prices.older = 'older-corrected'
  pricing.points = 1_010
  const corrected = await run()
  prices.older = 'older-before'
  pricing.points = 1_000
  expect([before, corrected, await run()]).toEqual([0, 1, 0])
})

it('stores again only the marks of lists edited or priced otherwise since', async () => {
  const rows = [list('same', 'marines'), list('edited', 'marines'), list('priced', 'marines')]
  const { stored, run } = store(rows, [
    mark('same', 'current-prices'),
    mark('edited', 'current-prices', 1_000, 0),
    mark('priced', 'current-prices', 990),
  ])
  expect([await run(), await run(), stored]).toEqual([0, 0, [['edited', 'priced'], []]])
})

it('sends no notice when a rollback restores prices an update that moved no total had brought', async () => {
  const { run } = store([list('current', 'marines')], [mark('current', 'before')])
  const before = prices.current!
  try {
    await run()
    prices.steady = 'steady-moved'
    const unmoved = await run()
    prices.current = 'current-corrected'
    pricing.points = 1_010
    const corrected = await run()
    prices.current = before
    pricing.points = 1_000
    expect([unmoved, corrected, await run()]).toEqual([0, 1, 0])
  } finally {
    prices.current = before
    prices.steady = 'steady-prices'
  }
})
