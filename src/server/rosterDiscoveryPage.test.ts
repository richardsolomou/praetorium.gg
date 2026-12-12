import { expect, it, vi } from 'vitest'
import { rosterDiscoverySchema } from '../contracts/schemas'
import type { RosterDiscoveryQuery } from '../core/rosterDiscovery'
import { trendingPageSchema } from '../core/rosterTrending'
import { tournamentDiscoverySchema } from '../core/tournamentDiscovery'
import type { RepositoryPort } from './productRepository'
import type { WinningList } from './winningLists'

const books = vi.hoisted(() => {
  // Dark Angels as the index advertises them: under each rules version's ID, never the base edition's bare book ID, which
  // a list moved off a retired rules version keeps.
  const darkAngels = '470a-6daa-9014-12df'
  const current = { id: 'mfm-1-7', name: 'MFM 1.7', status: 'released' as const }
  const retired = { id: 'mfm-1-6', name: 'MFM 1.6', status: 'retired' as const }
  // A tournament placing whose list imported on the bare book ID.
  const placing: WinningList = {
    id: '0123456789abcdef0123456789abcdef',
    name: 'Grand tournament winner',
    catalogueId: darkAngels,
    detachmentIds: [],
    disposition: null,
    limit: 2000,
    unitCount: 0,
    datasheets: [],
    fielded: [],
    points: 2000,
    reportedPoints: 2000,
    problem: null,
    placing: 1,
    record: 'W5 L0 D0',
    event: { name: 'GT', url: null, date: '2026-11-07', rounds: 5, players: 40, source: '40kstats' },
  }
  return {
    darkAngels,
    current,
    placing,
    factions: [
      { id: `${current.id}~${darkAngels}`, displayName: 'Dark Angels', edition: current, isDefault: true, detachments: [] },
      { id: `${retired.id}~${darkAngels}`, displayName: 'Dark Angels', edition: retired, isDefault: false, detachments: [] },
    ],
  }
})

vi.mock('./app', async () => {
  const { RosterService } = await import('./services/rosterService')
  const { discoveryPage } = await import('../core/rosterDiscovery')
  const saved = {
    id: 'tuesday',
    userId: 'owner',
    name: 'Tuesday list',
    automaticName: false,
    catalogueId: books.darkAngels,
    detachmentId: '[]',
    disposition: null,
    limit: 2000,
    picks: '[]',
    prep: null,
    tags: '[]',
    waivedRules: '[]',
    optionalRules: '[]',
    borrowedDetachmentId: null,
    visibility: 'public',
    source: 'editable',
    createdAt: 1,
    updatedAt: 2,
  }
  // Only the storage is fake: the product database's own query (`discoveryPage`) scopes by the saved IDs it is sent.
  const repository = {
    discoverRosters: async (query: RosterDiscoveryQuery) => discoveryPage([saved], query),
    profilesByIds: async () => new Map([['owner', { id: 'owner', name: 'Owner', image: null }]]),
    rosterEngagementCounts: async (keys: readonly string[]) => keys.map(() => null),
    // Trending ranks the tournament placing as the one list anyone opened.
    rankedRosterActivity: async () => [
      {
        list: { source: 'tournament', id: books.placing.id },
        cursor: { key: '0'.repeat(64), reuse: 0, opens: 1, at: 1, asOf: 1 },
        engagement: { keeps: 0, opens: 1 },
      },
    ],
  } as unknown as RepositoryPort
  const rosterService = new RosterService(repository, () => 0)
  return {
    app: () => ({
      factionIndexFor: async () => ({ factions: books.factions }),
      // The server reads a bare base-alias book on the base edition, as `factionFor` does.
      factionFor: async (id: string) => (id === books.darkAngels ? { id, edition: books.current } : null),
      service: { rosterService },
      repository,
      winningLists: { lists: () => ({ lists: [books.placing], checking: false }) },
    }),
  }
})
vi.mock('@tanstack/react-start', async (original) => {
  const builder = () => ({ validator: () => builder(), handler: (handler: unknown) => handler })
  return { ...(await original<typeof import('@tanstack/react-start')>()), createServerFn: builder }
})
vi.mock('./rpc', () => ({ rpc: (work: () => unknown) => work(), mutationRpc: (work: () => unknown) => work() }))
vi.mock('./storedRosterPrices', () => ({
  rosterPricesFor: async (rosters: readonly unknown[]) => rosters.map(() => ({ points: 2000, problem: null, assessment: { fielded: [] } })),
  currentPriceRevisions: async () => undefined,
}))

const shown = async (rules: string) => {
  const { discoverRosterPage } = await import('./rosterDiscoveryPage')
  const filter = rosterDiscoverySchema.parse({ faction: { in: [books.darkAngels], out: [] }, rules: { in: [rules], out: [] } })
  return (await discoverRosterPage(filter, null)).rosters.map(({ roster }) => roster.name)
}

it('finds a list on the bare book ID under its faction and the rules version it reads as', async () => {
  expect(await shown('current')).toEqual(['Tuesday list'])
  expect(await shown('archived')).toEqual([])
})

const tournamentShown = async (rules: string) => {
  const { discoverTournamentLists } = await import('./functions/winningLists')
  const invoke = discoverTournamentLists as unknown as (input: { data: unknown }) => Promise<{ lists: WinningList[] }>
  const data = tournamentDiscoverySchema.parse({ rules: { in: [rules], out: [] } })
  return (await invoke({ data })).lists.map(({ name }) => name)
}

const trendingShown = async (rules: string) => {
  const { trendingRosters } = await import('./trendingRosters')
  const page = trendingPageSchema.parse({ tournament: { rules: { in: [rules], out: [] } } })
  return (await trendingRosters(page, null)).rows.map((row) => (row.source === 'tournament' ? row.list.name : null))
}

it('finds a tournament list on the bare book ID in Discover under the rules version it reads as', async () => {
  expect(await tournamentShown('current')).toEqual(['Grand tournament winner'])
  expect(await tournamentShown('archived')).toEqual([])
})

it('finds a tournament list on the bare book ID in Trending under the rules version it reads as', async () => {
  expect(await trendingShown('current')).toEqual(['Grand tournament winner'])
  expect(await trendingShown('archived')).toEqual([])
})
