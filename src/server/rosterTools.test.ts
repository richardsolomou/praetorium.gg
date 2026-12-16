import { expect, it, vi } from 'vitest'
import { AgentTools } from './agentTools'
import { bookOf } from './catalogue.fixtures'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { gladiusList, gladiusTaskForce, intercessorSquad, VS_ONLY_RULES_VERSION, vsOnlyCatalogue } from './vsOnly.fixtures'

const book = bookOf({
  selectionEntries: ['Gunner', 'Leader', 'Trooper', 'Beast'].map((name) => ({ id: name.toLowerCase(), name, type: 'unit' as const })),
})
const vsCatalogue = vsOnlyCatalogue()
const roster = (picks: object[] = [{ entryId: 'gunner' }]) => ({
  name: 'Army',
  catalogueId: 'cat',
  detachmentIds: [],
  disposition: null,
  limit: 2000,
  prep: null,
  picks,
})
// Saved rosters as the services hold them: rosterAccess serves public and unlisted ones, and with a reader the owner's
// and those lent to them; ownRoster serves the owner's alone.
const saved = vi.hoisted(
  () =>
    new Map<string, { userId: string; visibility: 'public' | 'unlisted' | 'private'; lentTo?: string; roster: object }>([
      ['public-roster', { userId: 'player-2', visibility: 'public', roster: {} }],
      ['public-pair', { userId: 'player-2', visibility: 'public', roster: {} }],
      ['unlisted-roster', { userId: 'player-2', visibility: 'unlisted', roster: {} }],
      ['their-private-roster', { userId: 'player-2', visibility: 'private', roster: {} }],
      ['my-private-roster', { userId: 'player-1', visibility: 'private', roster: {} }],
      ['lent-private-roster', { userId: 'player-2', visibility: 'private', lentTo: 'player-1', roster: {} }],
    ]),
)
for (const row of saved.values()) row.roster = roster()
saved.get('public-pair')!.roster = { ...roster([{ entryId: 'gunner' }, { entryId: 'trooper' }]), updatedAt: 1000 }
// A squad holding a model ID its unit doesn't have, as a pick saved before VS Data renamed it would. Its book is VS Data's
// alone, so the pick isn't built at all.
const strayPick = { entryId: intercessorSquad.entryId, vs: { models: { [`${intercessorSquad.unit}.x`]: 5 }, options: {} } }
saved.set('public-stray', {
  userId: 'player-2',
  visibility: 'public',
  roster: { ...roster([strayPick]), ...gladiusList, detachmentIds: [...gladiusList.detachmentIds] },
})

vi.mock('./app', () => ({
  app: () => ({
    catalogueFor: async (id: string) => (id === 'cat' ? book : id === gladiusList.catalogueId ? vsCatalogue : null),
    rulesFor: async () => null,
    service: {
      rosterService: {
        rosterAccess: async (id: string, userId: string | null) => {
          const row = saved.get(id)
          const readable = row && (row.visibility !== 'private' || (userId !== null && [row.userId, row.lentTo].includes(userId)))
          return readable ? { roster: row.roster } : null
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
  publishedTextLocations: async () => ({ files: {} }),
}))
vi.mock('./servedVsData', () => ({ servedVsDataSummaries: async () => null, answerRuleSummary: async () => () => null }))

// The simulator runs on shared workers this test has none of; this grade names the units it was asked to grade.
vi.mock('./rosterGrades', () => ({
  calculateRosterGrades: async (input: { units: { entryId: string }[] }) => ({
    score: null,
    missing: [],
    units: input.units.map(({ entryId }) => ({ name: entryId })),
  }),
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
it.each(['public-roster', 'https://praetorium.gg/rosters/unlisted-roster/edit'])('checks %s as it checks the roster itself', async (id) => {
  const byId = await tools().execute('check_roster', { roster: id })
  const byJson = await tools().execute('check_roster', { roster: roster() })
  expect([byId, byId.isError]).toEqual([byJson, undefined])
})

it.each(['their-private-roster', 'lent-private-roster'])(
  "refuses another player's private roster, %s, with the answer a missing one gets",
  async (id) => {
    const [theirs, missing] = await Promise.all([
      signedIn.execute('check_roster', { roster: id }),
      signedIn.execute('check_roster', { roster: 'no-such-roster' }),
    ])
    expect([theirs, missing.isError]).toEqual([missing, true])
  },
)

it("reads the player's own private roster only for a signed-in reader", async () => {
  const [mine, anonymous] = await Promise.all([
    signedIn.execute('check_roster', { roster: 'my-private-roster' }),
    tools().execute('check_roster', { roster: 'my-private-roster' }),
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
  const answer = await tools().execute('check_roster', {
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

it('renumbers a pick that joins an added entry past the 100th position before removal', async () => {
  const full = Array.from({ length: 100 }, () => ({ entryId: 'trooper' }))
  const answer = await tools().execute('check_roster', {
    roster: roster(full),
    patch: {
      remove: [1, 2, 3],
      add: [{ entryId: 'beast' }, { entryId: 'leader', attachedTo: 100 }, { entryId: 'trooper', embarkedIn: 100 }],
    },
  })
  const { units } = (answer.structuredContent as { summary: { units: { name: string; entry: number; attachedToEntry?: number }[] } })
    .summary
  expect(units.slice(-3).map(({ name, entry, attachedToEntry }) => ({ name, entry, attachedToEntry }))).toEqual([
    { name: 'Beast', entry: 98, attachedToEntry: undefined },
    { name: 'Leader', entry: 99, attachedToEntry: 98 },
    { name: 'Trooper', entry: 100, attachedToEntry: undefined },
  ])
})

// A patch written against an older read of a saved roster may name other units by now, so it is refused; one that applies
// names the units it took out, so an agent sees a patch land on entries it did not mean.
it('refuses a patch against a stale read of a saved roster and names the entries a patch changes', async () => {
  const [stale, current] = await Promise.all([
    tools().execute('check_roster', { roster: 'public-pair', patch: { remove: [1], baseUpdatedAt: 999 } }),
    tools().execute('check_roster', {
      roster: 'public-pair',
      patch: { remove: [1], replace: [{ entry: 2, pick: { entryId: 'beast' } }], baseUpdatedAt: 1000 },
    }),
  ])
  expect(stale).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/^The saved roster has changed since/) }] })
  expect(current.structuredContent).toMatchObject({
    updatedAt: 1000,
    patched: { removed: [{ entry: 1, name: 'Gunner' }], replaced: [{ entry: 2, name: 'Trooper' }] },
  })
})

it('grades a saved roster with its patch applied', async () => {
  const answer = await tools().execute('grade_roster', { roster: 'public-pair', patch: { remove: [1] } })
  expect((answer.structuredContent as { grades: { units: { name: string }[] } }).grades.units).toEqual([{ name: 'trooper' }])
})

// An agent can name the VS Data records a summary's facts read, as it names a rule's: the list's Detachment, and the
// points snapshot its prices come from.
it('names the Detachment and points snapshot records a roster summary reads', async () => {
  const pick = vsFirstPickOf(vsCatalogue, gladiusList, intercessorSquad.entryId)!
  const list = {
    ...roster([{ entryId: intercessorSquad.entryId, vs: pick }]),
    ...gladiusList,
    detachmentIds: [...gladiusList.detachmentIds],
  }
  const answer = await tools().execute('check_roster', { roster: list })
  expect((answer.structuredContent as { summary: { records?: unknown } }).summary.records).toEqual([
    { kind: 'detachment', id: gladiusTaskForce.id },
    { kind: 'points-snapshot', id: VS_ONLY_RULES_VERSION },
  ])
})

// A saved pick the data can no longer build asks the player for another unit; the same ID in a pick the caller adds is
// the caller's to correct, so the answer names it and the IDs to use instead.
it('names a stray VS Data ID only in a pick the caller adds', async () => {
  const problems = async (patch?: object) => {
    const answer = await tools().execute('check_roster', { roster: 'public-stray', ...(patch ? { patch } : {}) })
    return (answer.structuredContent as { summary: { problems: string[] } }).summary.problems
  }
  const [stored, added] = await Promise.all([problems(), problems({ remove: [1], add: [strayPick] })])
  expect(stored).toEqual([
    'Intercessor Squad: this saved datasheet is no longer available; choose a current unit',
    '1 unit is missing from the current army data',
  ])
  expect(added).toEqual([
    `Intercessor Squad: it has no model ${intercessorSquad.unit}.x under vs.models; it takes ${intercessorSquad.intercessor}, ${intercessorSquad.sergeant}`,
  ])
})
