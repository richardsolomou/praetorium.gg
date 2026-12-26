import { expect, it, vi } from 'vitest'
import { decodeRosterExchange, encodeRosterExchange } from '../core/rosterExchange'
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

it('exports where units start, as text and as a code, only when the roster shows it', async () => {
  const tools = new AgentTools()
  registerRosterFileTools(tools)
  // An agent reads that a plan is left out before it exports a list for somebody else.
  expect(tools.descriptors({}).find(({ name }) => name === 'export_roster')!.description).toContain('startingPlanShown')
  const squad = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, list, intercessorSquad.entryId)! }
  const roster = {
    ...list,
    name: 'Planned army',
    disposition: null,
    limit: 2000,
    pointsBudget: null,
    prep: null,
    waivedRules: [],
    optionalRules: [],
    picks: [
      { ...squad, embarkedIn: 1 },
      { ...squad, startsIn: 'strategic-reserves' },
    ],
  }
  const exported = async (shown?: boolean) => {
    const answer = await tools.execute('export_roster', {
      roster: { ...roster, ...(shown === undefined ? {} : { startingPlanShown: shown }) },
    })
    const { text, code } = answer.structuredContent as { text: string; code: string }
    const { picks } = await decodeRosterExchange(code)
    return [/Embarked in|Starts in/.test(text), picks.map((pick) => pick.embarkedIn ?? pick.startsIn ?? null)]
  }
  expect([await exported(), await exported(false), await exported(true)]).toEqual([
    [false, [null, null]],
    [false, [null, null]],
    [true, [1, 'strategic-reserves']],
  ])
})
