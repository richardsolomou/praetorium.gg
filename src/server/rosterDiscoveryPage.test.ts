import { expect, it, vi } from 'vitest'
import { rosterDiscoverySchema } from '../contracts/schemas'
import type { RosterDiscoveryQuery } from '../core/rosterDiscovery'
import type { RepositoryPort } from './productRepository'

const books = vi.hoisted(() => {
  // Dark Angels as the index advertises them: under each rules version's ID, never the base edition's bare book ID, which
  // a list moved off a retired rules version keeps.
  const darkAngels = '470a-6daa-9014-12df'
  const current = { id: 'mfm-1-7', name: 'MFM 1.7', status: 'released' as const }
  const retired = { id: 'mfm-1-6', name: 'MFM 1.6', status: 'retired' as const }
  return {
    darkAngels,
    current,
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
  } as unknown as RepositoryPort
  const rosterService = new RosterService(repository, () => 0)
  return {
    app: () => ({
      factionIndexFor: async () => ({ factions: books.factions }),
      // The server reads a bare base-alias book on the base edition, as `factionFor` does.
      factionFor: async (id: string) => (id === books.darkAngels ? { id, edition: books.current } : null),
      service: { rosterService },
    }),
  }
})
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
