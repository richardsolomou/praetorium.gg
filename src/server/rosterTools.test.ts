import { expect, it, vi } from 'vitest'
import type { PriceInput } from '../contracts/schemas'
import { AgentTools } from './agentTools'
import { bookOf } from './catalogue.fixtures'

const book = bookOf({
  selectionEntries: ['Gunner', 'Leader', 'Trooper', 'Beast'].map((name) => ({ id: name.toLowerCase(), name, type: 'unit' as const })),
})
const roster = (picks: object[] = [{ entryId: 'gunner' }]) => ({
  name: 'Army',
  catalogueId: 'cat',
  detachmentIds: [],
  disposition: null,
  limit: 2000,
  prep: null,
  picks,
})
// Saved rosters as the services hold them: rosterAccess with no reader serves public and unlisted ones, and ownRoster
// serves the owner's.
const saved = vi.hoisted(
  () =>
    new Map<string, { userId: string; visibility: 'public' | 'unlisted' | 'private'; roster: object }>([
      ['public-roster', { userId: 'player-2', visibility: 'public', roster: {} }],
      ['unlisted-roster', { userId: 'player-2', visibility: 'unlisted', roster: {} }],
      ['their-private-roster', { userId: 'player-2', visibility: 'private', roster: {} }],
      ['my-private-roster', { userId: 'player-1', visibility: 'private', roster: {} }],
    ]),
)
for (const row of saved.values()) row.roster = roster()

vi.mock('./app', () => ({
  app: () => ({
    catalogueFor: async (id: string) => (id === 'cat' ? book : null),
    rulesFor: async () => null,
    service: {
      rosterService: {
        rosterAccess: async (id: string, userId: string | null) => {
          const row = saved.get(id)
          return row && (row.visibility !== 'private' || row.userId === userId) ? { roster: row.roster } : null
        },
      },
      sealedEventService: {
        ownRoster: async (userId: string, id: string) => {
          const row = saved.get(id)
          return row?.userId === userId ? row.roster : null
        },
      },
    },
  }),
}))
vi.mock('./publishedTextFiles', () => ({
  publishedTextLocations: async () => ({ files: {}, holds: () => false, recordsHolding: () => [] }),
}))
vi.mock('./servedVsData', () => ({ servedVsDataSummaries: async () => null, answerRuleSummary: async () => () => null }))
// The simulator runs on shared workers this test has none of; the grade names the picks it was given instead.
vi.mock('./rosterGrades', () => ({
  calculateRosterGrades: async (input: PriceInput) => ({ score: 70, missing: [], picks: input.units }),
}))

// Comparisons refused before any pairing runs never reach the simulator's workers.
vi.mock('./combatCalculationPool', () => ({ combatCalculationPool: {} }))

const { registerRosterTools } = await import('./rosterTools')
const { registerRosterComparisonTools } = await import('./rosterComparison')

const tools = (reader = async (): Promise<string | null> => null) => {
  const registered = new AgentTools()
  registerRosterTools(registered, reader)
  registerRosterComparisonTools(registered, reader)
  return registered
}
const signedIn = tools(async () => 'player-1')
it.each(['public-roster', 'https://praetorium.gg/rosters/unlisted-roster/edit', 'praetorium.gg/rosters/public-roster'])(
  'grades %s as it grades the roster itself',
  async (id) => {
    const byId = await tools().execute('grade_roster', { roster: id })
    const byJson = await tools().execute('grade_roster', { roster: roster() })
    expect([byId, byId.isError]).toEqual([byJson, undefined])
  },
)

it("refuses another player's private roster with the answer a missing one gets", async () => {
  const [theirs, missing] = await Promise.all([
    signedIn.execute('grade_roster', { roster: 'their-private-roster' }),
    signedIn.execute('grade_roster', { roster: 'no-such-roster' }),
  ])
  expect([theirs, missing.isError]).toEqual([missing, true])
})

it("reads the player's own private roster only for a signed-in reader", async () => {
  const [mine, anonymous] = await Promise.all([
    signedIn.execute('grade_roster', { roster: 'my-private-roster' }),
    tools().execute('grade_roster', { roster: 'my-private-roster' }),
  ])
  expect([mine.isError, anonymous.isError]).toEqual([undefined, true])
})

it('renumbers attachments once a patch removes, replaces and adds entries', async () => {
  const answer = await tools().execute('check_roster', {
    roster: roster([{ entryId: 'gunner' }, { entryId: 'leader', attachedTo: 2 }, { entryId: 'trooper' }]),
    patch: {
      remove: [1],
      replace: [{ entry: 3, pick: { entryId: 'beast' } }],
      add: [{ entryId: 'leader', attachedTo: 2 }],
    },
  })
  const { units } = (answer.structuredContent as { summary: { units: { name: string; entry: number; attachedToEntry?: number }[] } })
    .summary
  expect(units.map(({ name, entry, attachedToEntry }) => ({ name, entry, attachedToEntry }))).toEqual([
    { name: 'Leader', entry: 1, attachedToEntry: 2 },
    { name: 'Beast', entry: 2, attachedToEntry: undefined },
    { name: 'Leader', entry: 3, attachedToEntry: 2 },
  ])
})

it('refuses a patch that leaves a pick joined to an entry it removes', async () => {
  const answer = await tools().execute('grade_roster', {
    roster: roster([{ entryId: 'gunner' }, { entryId: 'leader', attachedTo: 2 }, { entryId: 'trooper' }]),
    patch: { remove: [3] },
  })
  expect(answer).toMatchObject({
    isError: true,
    content: [{ text: 'Entry 2 joins entry 3, which the patch removes; remove it too, or change its attachedTo.' }],
  })
})

it('names the side whose roster compare_rosters cannot read', async () => {
  const answer = await signedIn.execute('compare_rosters', { attacker: 'public-roster', defender: 'their-private-roster' })
  expect(answer).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/^Defending roster: No roster you can read/) }] })
})
