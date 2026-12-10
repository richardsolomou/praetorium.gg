import { expect, it, vi } from 'vitest'
import { rosterDiscoverySchema } from '../contracts/schemas'
import type { RosterDiscoveryQuery } from '../core/rosterDiscovery'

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
    list: { id: 'tuesday', name: 'Tuesday list', catalogueId: darkAngels, detachmentIds: [], limit: 2000, picks: [] },
  }
})

vi.mock('./app', () => ({
  app: () => ({
    factionIndexFor: async () => ({ factions: books.factions }),
    // The server reads a bare base-alias book on the base edition, as `factionFor` does.
    factionFor: async (id: string) => (id === books.darkAngels ? { id, edition: books.current } : null),
    service: {
      rosterService: {
        // The database holds no names: it scopes by the saved IDs it is sent, as the real query does.
        discoverRosters: async ({ catalogueIds }: RosterDiscoveryQuery) => {
          const found = [books.list].filter(({ catalogueId }) => !catalogueIds || catalogueIds.includes(catalogueId))
          const rosters = found.map((roster) => ({ summary: roster, owner: { id: 'owner', name: 'Owner' }, priceable: roster }))
          return { rosters, total: rosters.length, nextCursor: null }
        },
      },
    },
  }),
}))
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
