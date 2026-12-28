import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentTools } from './agentTools'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'

const { ownRoster, saveOwnedRoster, setRosterVisibility, capture, shelf, battles, playerProfile, playerRankings } = vi.hoisted(() => ({
  shelf: { value: null as LoadedCatalogue | null },
  ownRoster: vi.fn(),
  saveOwnedRoster: vi.fn(),
  setRosterVisibility: vi.fn(),
  capture: vi.fn(),
  battles: vi.fn(),
  playerProfile: vi.fn(),
  playerRankings: vi.fn(),
}))
vi.mock('./saveOwnedRoster', () => ({ saveOwnedRoster }))
vi.mock('./servedVsData', () => ({ servedVsDataSummaries: async () => null }))
vi.mock('./app', () => ({
  app: () => ({
    service: {
      battleFeedService: { battles },
      profileService: { playerProfile },
      standingsService: { playerRankings },
      sealedEventService: { ownRoster },
      rosterService: { setRosterVisibility },
    },
    telemetry: {
      posthog: {
        capture: (message: { distinctId: string; event: string; properties?: object }) =>
          capture(message.distinctId, message.event, message.properties),
      },
    },
    catalogueFor: async () => shelf.value,
    rulesFor: async () => null,
    battleFactionsFor: async () => [],
  }),
}))

import { registerAccountMcpTools } from './accountMcp'
import { rosterSummary } from './rosterTools'
import { bookOf, points } from './catalogue.fixtures'
import { gladiusList, intercessorSquad, vsOnlyCatalogue } from './vsOnly.fixtures'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import type { LoadedCatalogue } from '../shared/catalogueIndex'

beforeEach(() => {
  capture.mockReset()
  // A save reads back the roster it stored unless a test says otherwise.
  ownRoster.mockImplementation(async (_userId: string, id: string) => ({ ...saveOwnedRoster.mock.lastCall?.[1], id }))
})

const events = () => capture.mock.calls.map(([, event]) => event)
const roster = { name: '', catalogueId: 'necrons', detachmentIds: [], disposition: null, limit: 1_000, picks: [], prep: null }

async function call(userId: string, name: string, args: object) {
  const server = new McpServer({ name: 'account-test', version: '1.0.0' })
  const tools = new AgentTools()
  registerAccountMcpTools(tools, userId)
  tools.registerMcp(server, 'https://praetorium.gg', { scopes: {}, challenge: 'Bearer' })
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  try {
    const response = await transport.handleRequest(
      new Request('https://praetorium.gg/mcp', {
        method: 'POST',
        headers: {
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json',
          'MCP-Protocol-Version': '2025-06-18',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      }),
    )
    return response.json()
  } finally {
    await server.close()
  }
}

it('reads only the signed-in player’s roster', async () => {
  ownRoster.mockResolvedValueOnce({ id: 'roster-1', name: 'My army' })
  const response = await call('player-1', 'get_my_roster', { id: 'roster-1' })
  expect(response.result.structuredContent.roster.name).toBe('My army')
  expect(ownRoster).toHaveBeenLastCalledWith('player-1', 'roster-1')
})

it('returns an automatically titled roster without a name, so saving it back keeps the automatic title', async () => {
  ownRoster.mockResolvedValueOnce({ id: 'roster-1', name: 'N 2K - Overlord', automaticName: true })
  const response = await call('player-1', 'get_my_roster', { id: 'roster-1' })
  expect(response.result.structuredContent.roster.name).toBe('')
})

it('links a saved roster to its page so the assistant can share it', async () => {
  saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 1 })
  const response = await call('player-1', 'save_roster', roster)
  expect(response.result.structuredContent.url).toBe('https://praetorium.gg/rosters/roster-1')
})

it('saves under the calling agent’s own edit session, so its run of edits is one version of the list', async () => {
  saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 1 })
  await call('player-1', 'save_roster', roster)
  expect(saveOwnedRoster).toHaveBeenLastCalledWith(
    'player-1',
    expect.objectContaining({ session: expect.objectContaining({ id: 'browser-agent' }) }),
  )
})

describe('a roster an agent saves by VS Data IDs', () => {
  const loaded = vsOnlyCatalogue()
  const list = { ...roster, ...gladiusList, detachmentIds: [...gladiusList.detachmentIds] }
  const first = vsFirstPickOf(loaded, list, intercessorSquad.entryId)!
  const withWargear = (option: string) => ({
    entryId: intercessorSquad.entryId,
    vs: { ...first, options: { [intercessorSquad.wargearOption]: { [option]: 1 } } },
  })
  beforeEach(() => {
    shelf.value = loaded
    saveOwnedRoster.mockReset()
  })
  afterEach(() => {
    shelf.value = null
  })

  it('saves its wargear as sent and answers with the problems check_roster finds, as its summary words them', async () => {
    saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 1 })
    const sent = { ...list, picks: [withWargear(intercessorSquad.grenadeLauncher)] }
    ownRoster.mockResolvedValueOnce({ ...sent, id: 'roster-1' })
    const saved = await call('player-1', 'save_roster', sent)
    expect(saveOwnedRoster).toHaveBeenLastCalledWith('player-1', expect.objectContaining({ picks: sent.picks }))
    expect(saved.result.structuredContent.problems).toEqual((await rosterSummary(sent))!.problems)
  })

  it('says what a saved list playing without the list rules breaks, apart from its problems', async () => {
    saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 1 })
    const launchers = { ...first, options: { [intercessorSquad.wargearOption]: { [intercessorSquad.grenadeLauncher]: 3 } } }
    const sent = { ...list, waivedRules: ['warlord', 'list-rules'], picks: [{ entryId: intercessorSquad.entryId, vs: launchers }] }
    ownRoster.mockResolvedValueOnce({ ...sent, id: 'roster-1' })
    const saved = await call('player-1', 'save_roster', sent)
    expect(saved.result.structuredContent).toMatchObject({
      problems: [],
      waivedProblems: [expect.stringContaining('Grenade Launcher')],
    })
  })

  it('refuses wargear its datasheet does not offer, naming the unit, rather than saving a list that drops it', async () => {
    const response = await call('player-1', 'save_roster', { ...list, picks: [withWargear(`${intercessorSquad.unit}.missing`)] })
    expect(response.result.isError).toBe(true)
    expect(response.result.content[0].text).toContain(
      `Intercessor Squad (entry 1: it has no wargear ${intercessorSquad.unit}.missing under vs.options.${intercessorSquad.wargearOption};`,
    )
    expect(saveOwnedRoster).not.toHaveBeenCalled()
  })

  it('answers with the problems of the list as saved, counting a translation the save kept beside an unchanged pick', async () => {
    saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 1 })
    const stored = { ...list, picks: [{ entryId: intercessorSquad.entryId, vs: first }] }
    ownRoster.mockResolvedValueOnce({ ...stored, id: 'roster-1' })
    const response = await call('player-1', 'save_roster', {
      ...list,
      picks: [{ entryId: intercessorSquad.entryId, translatedVs: first }],
    })
    expect(response.result.isError).toBeFalsy()
    expect(response.result.structuredContent.problems).toEqual((await rosterSummary(stored))!.problems)
    expect(response.result.structuredContent.problems).not.toContainEqual(expect.stringContaining('missing from the current army data'))
  })

  it('keeps the translation get_my_roster served beside an edited pick as its own vs, as the builder edits it', async () => {
    saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 1 })
    const edited = { entryId: intercessorSquad.entryId, nickname: 'Squad Ultor' }
    const response = await call('player-1', 'save_roster', { ...list, picks: [{ ...edited, translatedVs: first }] })
    expect(response.result.isError).toBeFalsy()
    expect(saveOwnedRoster).toHaveBeenLastCalledWith('player-1', expect.objectContaining({ picks: [{ ...edited, vs: first }] }))
  })

  it('saves a datasheet the data no longer holds, as the builder keeps it', async () => {
    saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 1 })
    const response = await call('player-1', 'save_roster', { ...list, picks: [{ entryId: 'retired-datasheet' }] })
    expect(response.result.isError).toBeFalsy()
  })

  it('saves catalogue choices kept beside vs, as get_my_roster serves a translated pick', async () => {
    saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 1 })
    const picks = [{ ...withWargear(intercessorSquad.grenadeLauncher), models: 5, toggles: { [intercessorSquad.sergeant]: 1 } }]
    const response = await call('player-1', 'save_roster', { ...list, picks })
    expect(response.result.isError).toBeFalsy()
    expect(saveOwnedRoster).toHaveBeenLastCalledWith('player-1', expect.objectContaining({ picks }))
  })

  it('refuses a field a pick does not take by name', async () => {
    const response = await call('player-1', 'save_roster', {
      ...list,
      picks: [{ ...withWargear(intercessorSquad.grenadeLauncher), warlord: true }],
    })
    expect(response.result.isError).toBe(true)
    expect(response.result.content[0].text).toContain('warlord')
    expect(saveOwnedRoster).not.toHaveBeenCalled()
  })

  it('refuses a field vs does not take by name', async () => {
    const pick = withWargear(intercessorSquad.grenadeLauncher)
    const response = await call('player-1', 'save_roster', { ...list, picks: [{ ...pick, vs: { ...pick.vs, isWarlord: true } }] })
    expect(response.result.isError).toBe(true)
    expect(response.result.content[0].text).toContain('isWarlord')
  })
})

it('saves a catalogue pick and a translation get_my_roster served beside it, keeping only the pick', async () => {
  shelf.value = bookOf({ selectionEntries: [{ id: 'overlord', name: 'Overlord', type: 'model', costs: points(85) }] })
  saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 1 })
  const response = await call('player-1', 'save_roster', {
    ...roster,
    catalogueId: 'cat',
    picks: [{ entryId: 'overlord', models: 1, translatedVs: { models: { overlord: 1 }, options: {} } }],
  })
  shelf.value = null
  expect(response.result.isError).toBeFalsy()
  expect(saveOwnedRoster).toHaveBeenLastCalledWith('player-1', expect.objectContaining({ picks: [{ entryId: 'overlord', models: 1 }] }))
})

it('does not return a roster the player does not own', async () => {
  ownRoster.mockResolvedValueOnce(null)
  const response = await call('player-1', 'get_my_roster', { id: 'someone-elses-roster' })
  expect(response.result.isError).toBe(true)
})

it('answers a save whose roster reads back without one of three identical units as an error naming where, never as saved', async () => {
  saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', created: false, updatedAt: 1 })
  const squad = { entryId: 'strike-squad' }
  ownRoster.mockResolvedValueOnce({ ...roster, id: 'roster-1', picks: [squad, squad] })
  const response = await call('player-1', 'save_roster', { ...roster, id: 'roster-1', picks: [squad, squad, squad] })
  expect(response.result.isError).toBe(true)
  expect(response.result.content[0].text).toContain('holds 2 entries, not the 3 you sent, differing from entry 3')
})

// A save replaces the stored preparation, so one sent without it would erase the player's stratagems and secondaries.
it.each([undefined, {}, { stratagems: [] }])('refuses a save with prep %o, naming prep', async (prep) => {
  const { prep: _none, ...draft } = roster
  const response = await call('player-1', 'save_roster', prep ? { ...draft, prep } : draft)
  expect(response.result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('prep') }] })
})

it('answers a save whose roster no longer reads back as an error, never as saved', async () => {
  saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', created: false, updatedAt: 1 })
  ownRoster.mockResolvedValueOnce(null)
  const response = await call('player-1', 'save_roster', { ...roster, id: 'roster-1' })
  expect(response.result.isError).toBe(true)
  expect(response.result.content[0].text).toContain('can’t be read back')
})

it('counts a roster an agent creates, and tells the agent it made a new one', async () => {
  saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', created: true, updatedAt: 1 })
  const response = await call('player-1', 'save_roster', roster)
  expect(events()).toEqual(['roster_created'])
  expect(response.result.structuredContent.created).toBe(true)
})

it('does not count an agent’s edit of a saved roster as a creation', async () => {
  saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', created: false, updatedAt: 1 })
  const response = await call('player-1', 'save_roster', { ...roster, id: 'roster-1' })
  expect(events()).toEqual([])
  expect(response.result.structuredContent.created).toBe(false)
})

// An edit written against an older read of the list would undo what the player changed in the app since.
it('sends an agent’s baseUpdatedAt with its save, which refuses it over a roster saved since', async () => {
  saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 3 })
  await call('player-1', 'save_roster', { ...roster, id: 'roster-1', baseUpdatedAt: 2 })
  expect(saveOwnedRoster).toHaveBeenLastCalledWith('player-1', expect.objectContaining({ expectedUpdatedAt: 2 }))
})

// Without the mark a stored start in reserves outlives a save that leaves it out, as one from an app that can't read it does.
it('saves as code that reads where units start, so an agent’s list that leaves one out clears it', async () => {
  const list = { ...roster, id: 'roster-1', picks: [{ entryId: 'warriors' }] }
  saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 3 })
  await call('player-1', 'save_roster', list)
  const [, saved] = saveOwnedRoster.mock.lastCall!
  expect(saved).toMatchObject({ startingPlans: true, picks: [{ entryId: 'warriors' }] })
  expect(saved.picks[0]).not.toHaveProperty('startsIn')
})

it('reports a visibility change an agent makes', async () => {
  await call('player-1', 'set_roster_visibility', { id: 'roster-1', visibility: 'public' })
  expect(capture).toHaveBeenLastCalledWith('player-1', 'roster_visibility_updated', {
    visibility: 'public',
    delivery: 'direct',
    via: 'agent',
  })
})

it.each([['2261-79a5-19d9-1668', '2261-79a5-19d9-1668']])(
  'saves MCP input on %s as %s without remigrating it',
  async (catalogueId, expected) => {
    saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 1 })
    await call('player-1', 'save_roster', { ...roster, catalogueId, detachmentIds: ['3caf-c168-c372-51b1'] })
    expect(saveOwnedRoster).toHaveBeenLastCalledWith('player-1', expect.objectContaining({ catalogueId: expected }))
  },
)

const finished = {
  token: 'battle-1',
  createdAt: 0,
  lastActivity: 0,
  status: 'finished',
  playerIds: ['opponent', 'player-1'],
  playerDetails: [
    { id: 'opponent', name: 'Sam', automated: false },
    { id: 'player-1', name: 'Kieran', automated: false },
  ],
  players: ['Sam', 'Kieran'],
  sides: [0, 1],
  scores: [80, 60],
  primaries: [40, 30],
  secondaries: [40, 30],
  armies: [null, null],
  factions: [null, null],
  detachments: [[], []],
  result: { reason: 'completed', concededBy: null },
  settings: { limit: 2000, missionPackId: null },
  mission: null,
  deploymentId: null,
}

it('narrows an agent’s battle list by the filter and order it asks for', async () => {
  battles.mockResolvedValueOnce({ battles: [], nextCursor: null })
  await call('player-1', 'list_my_battles', { filter: { faction: { in: ['necrons'] } }, order: 'oldest' })
  expect(battles).toHaveBeenLastCalledWith(
    'player-1',
    null,
    { limit: 25, before: null, filter: { faction: { in: ['necrons'], out: [] } }, order: 'oldest' },
    [],
  )
})

it('reads a listed battle’s result from the signed-in player’s seat', async () => {
  battles.mockResolvedValueOnce({ battles: [finished], nextCursor: null })
  const response = await call('player-1', 'list_my_battles', {})
  expect(response.result.structuredContent.battles[0].result).toBe('lost')
})

it('reads an agent’s statistics from its own seat, narrowed as asked', async () => {
  playerProfile.mockResolvedValueOnce({
    record: { opponents: [] },
    performance: { detachments: [], missions: [], sizes: [] },
    facets: {},
  })
  playerRankings.mockResolvedValueOnce({ overall: null, factions: [], history: [] })
  await call('player-1', 'get_my_stats', { faction: 'necrons' })
  expect(playerProfile).toHaveBeenLastCalledWith('player-1', 'player-1', { faction: 'necrons' }, null, [])
})
