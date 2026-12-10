import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ROSTER_DISCOVERY_MAX_PAGE_SIZE,
  ROSTER_DISCOVERY_PAGE_SIZE,
  type RosterAudience,
  type RosterDiscoveryFilter,
} from '../../core/rosterDiscovery'
import type { RosterSort } from '../../core/rosterSort'
import {
  clearRosterUpdates,
  discoverRosters,
  importRoster,
  playedArmyDraft,
  playerRosters,
  rosterAccess,
  rostersLentToMe,
  savedRosterChangedIds,
} from './rosters'
import { catalogueChanges } from '../../core/catalogueChanges'
import type { CatalogueHistoryEntry } from '../../core/catalogueHistory'
import { playedCopy } from '../../core/playedArmies'

const mocks = vi.hoisted(() => ({
  playedArmy: vi.fn(),
  factionIndexFor: vi.fn(),
  factionFor: vi.fn(),
  discover: vi.fn(),
  lent: vi.fn(),
  access: vi.fn(),
  assessments: vi.fn(),
  totals: vi.fn(),
  publicRosters: vi.fn(),
  capture: vi.fn(),
  importInput: vi.fn(),
  savedRosters: vi.fn(),
  history: [] as CatalogueHistoryEntry[],
  seenAt: null as number | null,
  viewerId: null as string | null,
}))
vi.mock('@tanstack/react-start', () => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { createServerFn: builder }
})
vi.mock('../rpc', () => ({ rpc: (work: () => unknown) => work(), mutationRpc: (work: () => unknown) => work() }))
vi.mock('../app', () => ({
  app: () => ({
    factionIndexFor: mocks.factionIndexFor,
    factionFor: mocks.factionFor,
    // No prices revision, so nothing is stored and every list is priced.
    pricesRevision: () => null,
    catalogue: () => null,
    catalogueHistoryFor: async () => mocks.history,
    repository: {
      rosterPrices: async () => [],
      rosterUpdatesSeenAt: async () => mocks.seenAt,
      // As the stored mark does: it never moves back.
      clearRosterUpdates: async (_userId: string, at: number) => {
        mocks.seenAt = Math.max(mocks.seenAt ?? at, at)
      },
    },
    telemetry: { posthog: { capture: mocks.capture } },
    service: {
      battleFeedService: { playedArmy: mocks.playedArmy },
      rosterService: {
        discoverRosters: mocks.discover,
        rostersLentTo: mocks.lent,
        rosterAccess: mocks.access,
        publicRosters: mocks.publicRosters,
        savedRosters: mocks.savedRosters,
      },
    },
  }),
}))
vi.mock('../playerSession', () => ({
  currentUserId: async () => mocks.viewerId,
  requireUserId: async () => mocks.viewerId,
  forSignedIn: async (signedOut: unknown, work: (userId: string) => unknown) => (mocks.viewerId ? work(mocks.viewerId) : signedOut),
}))
vi.mock('../rosterPrices', () => ({ cachedRosterAssessmentsFor: mocks.assessments, cachedRosterTotalsFor: mocks.totals }))
vi.mock('../rosterImport', async (original) => ({
  ...(await original<typeof import('../rosterImport')>()),
  importRosterInput: mocks.importInput,
}))

type Discovered = {
  rosters: { roster: { id: string }; owner: { name: string }; points: number | null; problem: string | null }[]
  total: number | null
  nextCursor: { id: string } | null
}
const discover = discoverRosters as unknown as (input: {
  data: RosterDiscoveryFilter & { audience: RosterAudience; sort: RosterSort; before: null }
}) => Promise<Discovered>
const invoke = ({ data }: { data: RosterDiscoveryFilter & { audience?: RosterAudience; sort?: RosterSort; before: null } }) =>
  discover({ data: { audience: 'public', sort: 'updated-desc', ...data } })

const summary = (id: string, catalogueId: string) => ({ id, catalogueId, detachmentIds: ['awakened'], unitCount: 1 })
const entry = (id: string, catalogueId: string) => ({
  summary: summary(id, catalogueId),
  owner: { id: 'owner', name: 'Owner' },
  priceable: { id, catalogueId, picks: [{ entryId: 'warriors', note: 'Hold the left flank.' }] },
})

beforeEach(() => {
  vi.clearAllMocks()
  mocks.viewerId = null
  mocks.factionIndexFor.mockResolvedValue({
    factions: [
      { id: 'necrons', isDefault: true },
      { id: 'legacy~necrons', edition: { name: 'Old rules', status: 'retired' }, isDefault: false },
    ],
  })
  mocks.discover.mockResolvedValue({ rosters: [entry('current', 'necrons'), entry('archived', 'legacy~necrons')], nextCursor: null })
  mocks.assessments.mockImplementation(async (rosters: unknown[]) => rosters.map(() => ({ points: 990, verdict: { problem: null } })))
})

it('asks the product database for one bounded page of the rules versions in scope', async () => {
  await invoke({ data: { rules: { in: ['archived'], out: [] }, before: null } })
  expect(mocks.discover).toHaveBeenCalledWith({
    audience: 'public',
    viewerId: null,
    sort: 'updated-desc',
    catalogueIds: ['legacy~necrons'],
    detachmentIds: null,
    excludedDetachmentIds: [],
    namedOwnerIds: [],
    before: null,
    limit: ROSTER_DISCOVERY_PAGE_SIZE,
  })
})

it("asks for a signed-in player's friends' rosters as that player", async () => {
  mocks.viewerId = 'viewer'
  await invoke({ data: { audience: 'friends', before: null } })
  expect(mocks.discover).toHaveBeenCalledWith(expect.objectContaining({ audience: 'friends', viewerId: 'viewer' }))
})

it("does not ask for friends' rosters when nobody is signed in", async () => {
  await invoke({ data: { audience: 'friends', before: null } })
  expect(mocks.discover).not.toHaveBeenCalled()
})

it('reads nothing when no rules version is in that state', async () => {
  expect((await invoke({ data: { rules: { in: ['preview'], out: [] }, before: null } })).rosters).toEqual([])
})

it('does not ask the product database when no rules version is in that state', async () => {
  await invoke({ data: { rules: { in: ['preview'], out: [] }, before: null } })
  expect(mocks.discover).not.toHaveBeenCalled()
})

it('leaves out a roster that reads as another rules version than the filter asks for', async () => {
  expect((await invoke({ data: { rules: { in: ['current'], out: [] }, before: null } })).rosters.map((found) => found.roster.id)).toEqual([
    'current',
  ])
})

it("names each army's owner beside its points and legality", async () => {
  expect((await invoke({ data: { before: null } })).rosters[0]).toMatchObject({ owner: { name: 'Owner' }, points: 990, problem: null })
})

it('never sends unit notes to the reader', async () => {
  expect(JSON.stringify(await invoke({ data: { before: null } }))).not.toContain('Hold the left flank.')
})

it('opens a roster saved on an exact root book the faction index does not list', async () => {
  mocks.access.mockResolvedValue({ roster: { id: 'roster', catalogueId: 'necrons-root' }, editable: false })
  mocks.factionFor.mockImplementation(async (id: string) => (id === 'necrons-root' ? { id, name: 'Necrons' } : null))
  const read = rosterAccess as unknown as (input: { data: { id: string } }) => Promise<{ faction: { name: string } | null }>
  expect((await read({ data: { id: 'roster' } })).faction?.name).toBe('Necrons')
})

it('prices a lent roster for its card without sending its unit notes', async () => {
  mocks.viewerId = 'borrower'
  mocks.lent.mockResolvedValue([{ ...entry('lent', 'necrons'), lentAt: 1 }])
  const lent = JSON.stringify(await (rostersLentToMe as unknown as () => Promise<unknown>)())
  expect([lent.includes('"points":990'), lent.includes('Hold the left flank.')]).toEqual([true, false])
})

it('fills a Discover page past a short points-range read, and continues from the last list it shows', async () => {
  // In range of a 1,000-point size at the 990 points every list prices at here; the first read's list is not.
  const inRange = (id: string) => ({
    ...entry(id, 'necrons'),
    summary: { ...summary(id, 'necrons'), limit: 1_000 },
    priceable: { ...entry(id, 'necrons').priceable, name: id, limit: 1_000, createdAt: 1, updatedAt: 2 },
  })
  const following = Array.from({ length: ROSTER_DISCOVERY_PAGE_SIZE + 2 }, (_, index) => `listed-${index}`)
  mocks.discover
    .mockResolvedValueOnce({
      rosters: [entry('outside', 'necrons')],
      total: 1,
      nextCursor: { at: 2, id: 'outside', name: '', limit: 0, createdAt: 0 },
    })
    .mockResolvedValueOnce({ rosters: following.map(inRange), total: following.length, nextCursor: null })
  const found = await discover({ data: { audience: 'public', sort: 'updated-desc', before: null, discover: true } as never })
  expect({
    reads: mocks.discover.mock.calls.map(([query]) => {
      const { limit, before } = query as { limit: number; before: { id: string } | null }
      return { limit, after: before?.id ?? null }
    }),
    shown: found.rosters.map(({ roster }) => roster.id),
    next: found.nextCursor,
  }).toEqual({
    // The second read continues from where the first stopped.
    reads: [
      { limit: ROSTER_DISCOVERY_PAGE_SIZE, after: null },
      { limit: ROSTER_DISCOVERY_MAX_PAGE_SIZE, after: 'outside' },
    ],
    shown: following.slice(0, ROSTER_DISCOVERY_PAGE_SIZE),
    // Every field the next request orders by, from the last list shown.
    next: {
      at: 2,
      id: following[ROSTER_DISCOVERY_PAGE_SIZE - 1],
      name: following[ROSTER_DISCOVERY_PAGE_SIZE - 1],
      limit: 1_000,
      createdAt: 1,
    },
  })
})

it("shows a profile list's priced total, the quick total only where pricing has none, and a label only for an unnamed list", async () => {
  const list = (id: string, name: string) => ({ ...entry(id, 'necrons').priceable, name, updatedAt: 2, limit: 2_000 })
  mocks.publicRosters.mockResolvedValue({
    summaries: [],
    priceable: [list('named', 'Named'), list('unpriced', 'Unpriced'), list('unnamed', '')],
  })
  mocks.assessments.mockImplementation(async (rosters: { id: string }[]) =>
    rosters.map(({ id }) => ({ points: id === 'unpriced' ? null : 1_990, verdict: { problem: null } })),
  )
  mocks.totals.mockImplementation(async (rosters: unknown[]) => rosters.map(() => ({ points: 1_500, label: 'Necrons 2,000' })))
  const read = playerRosters as unknown as (input: { data: { userId: string } }) => Promise<{ totals: unknown[] }>
  expect((await read({ data: { userId: 'owner' } })).totals).toEqual([
    { id: 'named', points: 1_990, label: 'Named' },
    { id: 'unpriced', points: 1_500, label: 'Unpriced' },
    { id: 'unnamed', points: 1_990, label: 'Necrons 2,000' },
  ])
})

describe('a legality filter', () => {
  const priced = (id: string) => ({
    ...entry(id, 'necrons'),
    priceable: { id, catalogueId: 'necrons', name: id, limit: 2_000, createdAt: 1, updatedAt: 2, picks: [] },
  })
  const page = (ids: string[], nextCursor: unknown) => ({ rosters: ids.map(priced), total: ids.length, nextCursor })
  const legal = { legality: { in: ['legal'], out: [] } }
  const cursor = { at: 2, id: 'walked', name: '', limit: 0, createdAt: 0 }

  it('reads on past a page with no legal roster', async () => {
    mocks.assessments.mockImplementationOnce(async (rosters: unknown[]) =>
      rosters.map(() => ({ points: 990, verdict: { problem: 'not-legal' } })),
    )
    mocks.discover.mockResolvedValueOnce(page(['illegal'], cursor)).mockResolvedValueOnce(page(['fine'], null))
    const found = await invoke({ data: { ...legal, before: null } })
    expect(found.rosters.map(({ roster }) => roster.id)).toEqual(['fine'])
  })

  it('continues from the last roster it kept when one read overfills the page', async () => {
    const ids = Array.from({ length: ROSTER_DISCOVERY_PAGE_SIZE + 2 }, (_, index) => `roster-${index}`)
    mocks.discover.mockResolvedValueOnce(page(ids, cursor))
    const found = await invoke({ data: { ...legal, before: null } })
    expect(found.nextCursor).toMatchObject({ id: `roster-${ROSTER_DISCOVERY_PAGE_SIZE - 1}` })
  })

  it('gives no total, since the database counted rosters the filter drops', async () => {
    mocks.discover.mockResolvedValueOnce(page(['fine'], null))
    expect((await invoke({ data: { ...legal, before: null } })).total).toBeNull()
  })
})

it.each([['current-rosters~2261-79a5-19d9-1668', '2261-79a5-19d9-1668']])(
  'copies a played army from %s on its resolved rules',
  async (catalogueId, expected) => {
    const detachmentIds = ['3caf-c168-c372-51b1']
    // The service gives the copy of what the battle fielded (`playedCopy`), which the draft takes its IDs from.
    mocks.playedArmy.mockResolvedValue({
      name: 'Army',
      playedAt: 0,
      catalogueId,
      detachmentIds,
      disposition: null,
      limit: 1000,
      waivedRules: [],
      copy: playedCopy({ catalogueId, detachmentIds, picks: [] }, 0),
    })
    const invokePlayedArmy = playedArmyDraft as unknown as (input: {
      data: { token: string; playerId: string }
    }) => Promise<{ catalogueId: string }>
    expect((await invokePlayedArmy({ data: { token: 'battle', playerId: 'player' } })).catalogueId).toBe(expected)
  },
)

describe('an imported list', () => {
  const importText = importRoster as unknown as (input: { data: { file: string } }) => Promise<unknown>
  /** The `roster_imported` properties a signed-in import sends for a list printed at one total and priced at another. */
  const sent = async (reportedPoints: number | null, currentPoints: number | null) => {
    mocks.viewerId = 'player'
    mocks.importInput.mockResolvedValue({
      result: {
        catalogueId: 'necrons',
        detachmentIds: [],
        limit: 2000,
        units: [{ entryId: 'technomancer' }],
        unknown: [],
        unplaced: [],
        format: 'battlebase',
        reportedPoints,
        currentPoints,
      },
      loaded: null,
      rules: null,
    })
    mocks.capture.mockClear()
    await importText({ data: { file: 'pasted list' } })
    expect(mocks.capture.mock.calls.map(([capture]) => capture.event)).toEqual(['roster_imported'])
    return mocks.capture.mock.calls[0]![0].properties as Record<string, unknown>
  }

  it('records whether the printed total differs from the priced one, and never either total', async () => {
    const differing = await sent(1995, 1005)
    expect(differing).toMatchObject({ points_mismatch: true })
    expect(Object.values(differing)).not.toContain(1995)
    expect(Object.values(differing)).not.toContain(1005)
    expect(await sent(1005, 1005)).toMatchObject({ points_mismatch: false })
    // A total either side could not read is no disagreement.
    expect(await sent(1995, null)).toMatchObject({ points_mismatch: false })
    expect(await sent(null, 1005)).toMatchObject({ points_mismatch: false })
    expect(await sent(Infinity, 1005)).toMatchObject({ points_mismatch: false })
  })
})

describe('the data update notice', () => {
  const squadPriced = (recordedAt: number, from: number, to: number): CatalogueHistoryEntry => ({
    from: 'earlier',
    revisions: {},
    recordedAt,
    changes: catalogueChanges(
      { datasheets: [{ catalogueId: 'cat', faction: 'Test', id: 'squad', name: 'Squad', points: from, costs: [] }], detachments: [] },
      { datasheets: [{ catalogueId: 'cat', faction: 'Test', id: 'squad', name: 'Squad', points: to, costs: [] }], detachments: [] },
    ),
  })
  const list = (id: string, updatedAt: number) => ({
    id,
    catalogueId: 'cat',
    detachmentIds: [],
    limit: 1_000,
    picks: [{ entryId: 'squad' }],
    updatedAt,
    waivedRules: [],
  })
  const changed = savedRosterChangedIds as unknown as () => Promise<string[]>
  const clear = clearRosterUpdates as unknown as (input: { data: { countedAt: number } }) => Promise<null>

  it('clears only the updates its count was read against, and comes back for the next one', async () => {
    mocks.viewerId = 'player'
    mocks.seenAt = null
    mocks.savedRosters.mockResolvedValue([list('saved-early', 100), list('saved-late', 500)])
    // Counted from the save, the second update undoes the first, so the list reads unchanged until a clear splits them.
    mocks.history = [squadPriced(200, 70, 80), squadPriced(300, 80, 70)]
    const uncleared = await changed()
    await clear({ data: { countedAt: 250 } })
    const afterFirst = await changed()
    await clear({ data: { countedAt: 350 } })
    const afterBoth = await changed()
    mocks.history = [...mocks.history, squadPriced(400, 70, 75)]
    const nextUpdate = await changed()

    expect({ uncleared, afterFirst, afterBoth, nextUpdate, seenAt: mocks.seenAt }).toEqual({
      uncleared: [],
      afterFirst: ['saved-early'],
      afterBoth: [],
      nextUpdate: ['saved-early'],
      seenAt: 300,
    })
  })
})
