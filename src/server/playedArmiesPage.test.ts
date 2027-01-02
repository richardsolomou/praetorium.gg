import { beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ feed: vi.fn(), revisions: vi.fn(), stored: vi.fn(), picks: vi.fn(), priced: vi.fn() }))
vi.mock('./app', () => ({
  app: () => ({
    factionIndexFor: async () => ({ factions: [] }),
    battleFactionsFor: async () => [],
    factionFor: async () => null,
    repository: { playedRevisionsForOperator: mocks.revisions },
    service: { battleFeedService: { playedArmies: mocks.feed } },
  }),
}))
vi.mock('./armySummaries', () => ({
  storedPlayedSummaries: mocks.stored,
  playedPicks: mocks.picks,
  pickedSummariesFor: mocks.priced,
}))

/** An army as the feed listed it at its battle's revision 1. */
const army = (name: string) => ({
  name,
  battle: name,
  battleId: name,
  revision: 1,
  player: { id: 'alice' },
  catalogueId: 'necrons',
  copied: { catalogueId: 'necrons', familyId: 'necrons', detachmentIds: [] },
  detachments: [],
  limit: 2000,
  disposition: null,
  outcome: { result: 'won', opponents: [] },
  against: [],
  playedAt: 1,
})
type Listed = ReturnType<typeof army>
const summary = (points: number, name = '') => ({ points, problem: null, fielded: [{ entryId: `unit ${name}` }] })

beforeEach(() => {
  const listed = ['same', 'changed', 'reopened', 'unstored'].map(army)
  mocks.feed.mockReset().mockImplementation(async (_viewer, _before, _factions, accepts: (armies: Listed[]) => Promise<Listed[]>) => ({
    armies: await accepts(listed),
    nextCursor: null,
  }))
  // The public feed no longer shows the reopened battle, and the changed one has moved on.
  mocks.revisions.mockReset().mockResolvedValue([
    { battleId: 'same', revision: 1 },
    { battleId: 'changed', revision: 2 },
    { battleId: 'unstored', revision: 1 },
  ])
  mocks.stored
    .mockReset()
    .mockImplementation(async (armies: Listed[]) => armies.map(({ name }) => (name === 'unstored' ? undefined : summary(1000, name))))
  mocks.picks
    .mockReset()
    .mockImplementation(async (armies: Listed[]) => armies.map(({ name }) => (name === 'reopened' ? null : { picks: [{ entryId: name }] })))
  mocks.priced
    .mockReset()
    .mockImplementation(async (armies: Listed[]) => armies.map(({ name }) => summary(name === 'changed' ? 1500 : 1800)))
})

const shown = async (filter: object = {}) => {
  const { playedArmiesPage } = await import('./playedArmiesPage')
  const { armies } = await playedArmiesPage('reader', { before: null, ...filter })
  return armies.map(({ name, points }) => [name, points])
}

it('takes a stored summary only for a battle still public and unchanged, and reads the log of every other', async () => {
  expect(await shown()).toEqual([
    ['same', 1000],
    ['changed', 1500],
    ['unstored', 1800],
  ])
  expect(mocks.revisions).toHaveBeenCalledWith(['same', 'changed', 'reopened', 'unstored'], 'reader')
  expect(mocks.picks.mock.calls.map(([armies]) => (armies as Listed[]).map(({ name }) => name))).toEqual([
    ['changed', 'reopened', 'unstored'],
  ])
})

it('filters by points and unit across stored and freshly priced armies', async () => {
  expect(await shown({ points: { in: ['1500-1999'], out: [] } })).toEqual([
    ['changed', 1500],
    ['unstored', 1800],
  ])
  expect(await shown({ unit: { in: ['unit same'], out: [] } })).toEqual([['same', 1000]])
})
