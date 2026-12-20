import { expect, it, vi } from 'vitest'

vi.mock('./battlebase', () => ({ battlebaseCode: vi.fn() }))
vi.mock('./battlebaseAccountImport', () => ({ importBattlebaseHistory: vi.fn(), linkedBattlebaseAccount: vi.fn() }))
vi.mock('./mutationTelemetry', () => ({ captureMutation: vi.fn(), checkInSealedEventEntrant: vi.fn(), inviteFriendToBattle: vi.fn() }))
vi.mock('./productActions', () => ({ productActions: {} }))
vi.mock('./tournamentTableActions', () => ({ reopenTournamentTable: vi.fn(), tournamentBattlefieldRules: vi.fn() }))
vi.mock('./app', () => ({
  app: () => ({
    service: { rosterService: { collectionWishes: async () => ({ warriors: 1, 'vs-only-scarabs': 2, retired: 3 }) } },
    collectionUnitsFor: async () => [
      { catalogueId: 'necrons', name: 'Necrons', units: [{ id: 'warriors', slug: 'necron-warriors', name: 'Necron Warriors' }] },
    ],
    // The simulator's shelves also hold the units only VS Data defines, whose ids list_units gives and a wishlist keeps.
    combatUnitsFor: async () => [
      {
        catalogueId: 'necrons',
        name: 'Necrons',
        units: [
          { id: 'warriors', slug: 'necron-warriors', name: 'Necron Warriors' },
          { id: 'vs-only-scarabs', slug: 'canoptek-scarab-swarms', name: 'Canoptek Scarab Swarms', vs: { pick: 'scarabs' } },
        ],
      },
    ],
  }),
}))

import { AgentTools } from './agentTools'
import { workflowAccountTools } from './workflowAccountTools'

it('names each wish by the id list_units gave it, a unit only VS Data defines included', async () => {
  const tools = new AgentTools()
  workflowAccountTools.get_my_collection_wishlist.register(tools, 'get_my_collection_wishlist', 'player-1')
  const result = await tools.execute('get_my_collection_wishlist', {})
  expect(result.structuredContent?.wishlist).toEqual([
    { id: 'warriors', name: 'Necron Warriors', wanted: 1 },
    { id: 'vs-only-scarabs', name: 'Canoptek Scarab Swarms', wanted: 2 },
    { id: 'retired', name: 'A datasheet from earlier rules', wanted: 3 },
  ])
})
