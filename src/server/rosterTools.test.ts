import { expect, it, vi } from 'vitest'
import { AgentTools } from './agentTools'
import { bookOf } from './catalogue.fixtures'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { SAVED_CHOICE_UNAVAILABLE } from '../shared/vsDataLegality'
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
vi.mock('./servedVsData', () => ({ servedVsDataSummaries: async () => null }))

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

// A check reads no stratagems or secondaries, so a draft sent without them is checked as one that chose none.
it.each([{}, { stratagems: [] }, { secondaries: [] }, undefined])('checks a roster with prep %o as one with prep null', async (prep) => {
  const { prep: _none, ...draft } = roster()
  const [sent, none] = await Promise.all([
    tools().execute('check_roster', { roster: prep ? { ...draft, prep } : draft }),
    tools().execute('check_roster', { roster: roster() }),
  ])
  expect([sent, sent.isError]).toEqual([none, undefined])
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

it('tells an agent what a list playing without the list rules breaks, apart from what stops it being fielded', async () => {
  const pick = vsFirstPickOf(vsCatalogue, gladiusList, intercessorSquad.entryId)!
  const launchers = { ...pick, options: { ...pick.options, [intercessorSquad.wargearOption]: { [intercessorSquad.grenadeLauncher]: 3 } } }
  const summary = async (waivedRules: string[]) => {
    const list = {
      ...roster([{ entryId: intercessorSquad.entryId, vs: launchers }]),
      ...gladiusList,
      detachmentIds: [...gladiusList.detachmentIds],
    }
    const answer = await tools().execute('check_roster', { roster: { ...list, waivedRules } })
    return (answer.structuredContent as { summary: { problems: string[]; waivedProblems?: string[] } }).summary
  }
  const [held, waived] = await Promise.all([summary(['warlord']), summary(['warlord', 'list-rules'])])
  expect(held.waivedProblems).toBeUndefined()
  expect(held.problems.length).toBeGreaterThan(0)
  expect({ problems: waived.problems, waived: waived.waivedProblems }).toEqual({ problems: [], waived: held.problems })
})

it('tells an agent which units can’t start where a list plans them, by entry and why', async () => {
  const pick = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(vsCatalogue, gladiusList, intercessorSquad.entryId)! }
  const problems = async (...picks: object[]) => {
    const list = { ...roster(picks), ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], waivedRules: ['warlord'] }
    const answer = await tools().execute('check_roster', { roster: list })
    return (answer.structuredContent as { summary: { problems: string[] } }).summary.problems
  }
  expect(await problems({ ...pick, embarkedIn: 1 }, { ...pick, startsIn: 'deep-strike' })).toEqual([
    "Intercessor Squad (entry 1) can't start embarked as saved: choose a transport in this army",
    "Intercessor Squad (entry 2) can't start in Deep Strike as saved: the roster data does not support that formation",
  ])
  expect(await problems({ ...pick, startsIn: 'strategic-reserves' }, pick)).toEqual([])
})

// A saved pick holding a model the data no longer has keeps its unit and asks the player to reselect its options; the
// same ID in a pick the caller adds is the caller's to correct, so the answer names it and the IDs to use instead.
it('names a stray VS Data ID only in a pick the caller adds', async () => {
  const problems = async (patch?: object) => {
    const answer = await tools().execute('check_roster', { roster: 'public-stray', ...(patch ? { patch } : {}) })
    return (answer.structuredContent as { summary: { problems: string[] } }).summary.problems
  }
  const [stored, added] = await Promise.all([problems(), problems({ remove: [1], add: [strayPick] })])
  expect(stored).toEqual([`Intercessor Squad: ${SAVED_CHOICE_UNAVAILABLE}`])
  expect(added).toEqual([
    `Intercessor Squad: it has no model ${intercessorSquad.unit}.x under vs.models; it takes ${intercessorSquad.intercessor}, ${intercessorSquad.sergeant}`,
  ])
})
