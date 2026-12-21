import { expect, it, vi } from 'vitest'
import { encodeRosterExchange } from '../core/rosterExchange'
import { AgentTools } from './agentTools'
import { bookOf } from './catalogue.fixtures'

const book = bookOf({ selectionEntries: [{ id: 'gunner', name: 'Gunner', type: 'unit' as const }] })

vi.mock('./app', () => ({
  app: () => ({
    factionFor: async (id: string) => (id === 'cat' ? { id, bookNames: ['Army'], displayName: 'Army', isDefault: true } : null),
    catalogueFor: async (id: string) => (id === 'cat' ? book : null),
    rulesFor: async () => null,
  }),
}))

const { registerRosterFileTools } = await import('./rosterFileTools')

it('counts an exchange entry kept only to be replaced as kept, never as matched', async () => {
  const tools = new AgentTools()
  registerRosterFileTools(tools)
  // The second entry names a datasheet the rules version no longer builds, which the import keeps for the player to replace.
  const file = await encodeRosterExchange({
    name: 'Exchanged army',
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 2000,
    picks: [{ entryId: 'gunner' }, { entryId: 'retired-unit' }],
  })
  const answer = await tools.execute('import_roster', { file })
  const { review } = answer.structuredContent as { review: { matchedEntries: number; sourceEntries: number } }
  expect([review.matchedEntries, review.sourceEntries]).toEqual([1, 2])
})
