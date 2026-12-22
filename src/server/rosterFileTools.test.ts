import { expect, it, vi } from 'vitest'
import { encodeRosterExchange } from '../core/rosterExchange'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { AgentTools } from './agentTools'
import { intercessorSquad, spaceMarines, vsOnlyCatalogue } from './vsOnly.fixtures'

const loaded = vsOnlyCatalogue()
const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] as string[] }

vi.mock('./app', () => ({
  app: () => ({
    factionFor: async (id: string) =>
      id === spaceMarines.catalogueId ? { id, bookNames: ['Space Marines'], displayName: 'Space Marines', isDefault: true } : null,
    catalogueFor: async (id: string) => (id === spaceMarines.catalogueId ? loaded : null),
    rulesFor: async () => null,
  }),
}))

const { registerRosterFileTools } = await import('./rosterFileTools')

it('counts an exchange entry kept only to be replaced as kept, never as matched', async () => {
  const tools = new AgentTools()
  registerRosterFileTools(tools)
  // The second entry names a datasheet the rules version no longer builds, which the import keeps for the player to replace.
  const file = await encodeRosterExchange({
    ...list,
    name: 'Exchanged army',
    disposition: null,
    limit: 2000,
    picks: [{ entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, list, intercessorSquad.entryId)! }, { entryId: 'retired-unit' }],
  })
  const answer = await tools.execute('import_roster', { file })
  const { review } = answer.structuredContent as { review: { matchedEntries: number; sourceEntries: number } }
  expect([review.matchedEntries, review.sourceEntries]).toEqual([1, 2])
})
