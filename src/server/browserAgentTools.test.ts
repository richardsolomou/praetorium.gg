import { createHash } from 'node:crypto'
import { beforeEach, expect, it, vi } from 'vitest'

const { user, ownRoster, usableRoster, saveOwnedRoster, createGroup, updateGroup, capture } = vi.hoisted(() => ({
  createGroup: vi.fn(async () => ({ token: 'group-token' })),
  updateGroup: vi.fn(async () => undefined),
  capture: vi.fn(),
  user: vi.fn(),
  ownRoster: vi.fn(),
  usableRoster: vi.fn(),
  saveOwnedRoster: vi.fn(),
}))
vi.mock('./saveOwnedRoster', () => ({ saveOwnedRoster }))
vi.mock('./playerSession', () => ({ currentUser: user }))
vi.mock('./servedVsData', () => ({ servedVsDataSummaries: async () => null }))
vi.mock('./app', () => ({
  app: () => ({
    service: {
      sealedEventService: {
        ownRoster,
        sealedEvent: async () => ({
          entries: [
            { userId: 'player-1', name: 'Me' },
            { userId: 'opponent-1', name: 'Ada' },
          ],
        }),
      },
      groupService: { createGroup, updateGroup },
      rosterService: {
        usableRoster,
        rosterAccess: async () => ({ roster: { name: 'My army' } }),
        rosterRevision: async () => ({
          revision: { id: 'roster-1:1', name: null, content: '{"name":"My army"}' },
          rosterId: 'roster-1',
          rosterName: 'My army',
          current: false,
        }),
      },
    },
    telemetry: { posthog: { capture } },
    repository: { playerDefaults: async () => ({ rosterVisibility: 'public', battleSize: 2000 }) },
    catalogueFor: async () => null,
    rulesFor: async () => null,
    battleFactionsFor: async () => [],
  }),
}))
vi.mock('./referenceApi', () => ({ activeReferenceCorpus: async () => null, referenceDocumentFor: async () => null }))

import { browserAgentDescriptors, executeBrowserAgentTool, prepareBrowserAgentWrite } from './browserAgentTools'
import { additionalAccountScopes } from './additionalAccountTools'

beforeEach(() => {
  user.mockResolvedValue({ id: 'player-1', impersonatedBy: null })
  ownRoster.mockResolvedValue({ id: 'roster-1', name: 'My army' })
  usableRoster.mockResolvedValue({ roster: { id: 'roster-1', name: 'My army' }, lentBy: null })
})

it('exposes every MCP tool and both resources and prompts for a signed-in player', async () => {
  const tools = await browserAgentDescriptors()
  expect(tools.map((tool) => tool.name).sort()).toEqual(
    [
      ...Object.keys(additionalAccountScopes),
      'list_my_rosters',
      'get_my_roster',
      'list_my_battles',
      'get_my_battle',
      'get_my_stats',
      'save_roster',
      'set_roster_visibility',
      'copy_roster',
      'delete_roster',
      'set_roster_archived',
      'get_my_collection',
      'import_roster',
      'export_roster',
      'list_winning_lists',
      'list_public_battles',
      'get_public_battle',
      'list_public_rosters',
      'get_public_roster',
      'get_winning_list',
      'create_battle',
      'submit_battle_action',
      'list_my_opponents',
      'get_my_battle_report',
      'delete_battle',
      'list_my_events',
      'get_my_group',
      'get_my_event',
      'join_group',
      'join_league',
      'submit_event_roster',
      'start_event_battle',
      'search_reference',
      'get_reference',
      'get_reference_record',
      'get_mission_matchup',
      'list_factions',
      'list_reference',
      'list_units',
      'simulate_combat',
      'simulate_focus_fire',
      'optimize_loadout',
      'compare_enhancements',
      'compare_units',
      'get_unit_options',
      'list_data_updates',
      'check_roster',
      'compare_rosters',
      'get_skill',
      'get_praetorium_guide',
      'get_reference_status',
      'answer_rules_question',
      'explain_mission_matchup',
    ].sort(),
  )
})

it('exposes only public tools while signed out', async () => {
  user.mockResolvedValue(null)
  expect((await browserAgentDescriptors()).filter((tool) => tool.account)).toEqual([])
})

it('does not expose account tools during impersonation', async () => {
  user.mockResolvedValue({ id: 'player-1', impersonatedBy: 'admin-1' })
  expect((await browserAgentDescriptors()).filter((tool) => tool.account)).toEqual([])
})

it('requires approval for each account write', async () => {
  const tools = await browserAgentDescriptors()
  expect(
    tools
      .filter((tool) => !tool.readOnly)
      .map((tool) => tool.name)
      .sort(),
  ).toEqual(
    [
      ...Object.entries(additionalAccountScopes)
        .filter(([, scope]) => scope === 'mcp:manage')
        .map(([name]) => name),
      'copy_roster',
      'copy_roster_version',
      'create_battle',
      'delete_battle',
      'delete_roster',
      'join_group',
      'join_league',
      'restore_roster_version',
      'save_roster',
      'send_feedback',
      'set_roster_archived',
      'set_roster_visibility',
      'start_event_battle',
      'submit_battle_action',
      'submit_event_roster',
    ].sort(),
  )
})

it('binds account calls to the current server session', async () => {
  await executeBrowserAgentTool('get_my_roster', { id: 'roster-1' }, 'player-1')
  expect(ownRoster).toHaveBeenLastCalledWith('player-1', 'roster-1')
})

it('refuses a handler retained from another account', async () => {
  await expect(executeBrowserAgentTool('get_my_roster', { id: 'roster-1' }, 'player-2')).rejects.toMatchObject({ status: 401 })
})

it('refuses private reads after sign-out', async () => {
  user.mockResolvedValue(null)
  await expect(executeBrowserAgentTool('get_my_roster', { id: 'roster-1' }, 'player-1')).rejects.toMatchObject({ status: 401 })
})

it('refuses account calls during impersonation even when the id matches', async () => {
  user.mockResolvedValue({ id: 'player-1', impersonatedBy: 'admin-1' })
  await expect(executeBrowserAgentTool('get_my_roster', { id: 'roster-1' }, 'player-1')).rejects.toMatchObject({ status: 401 })
})

it('does not treat inherited object names as tools', async () => {
  await expect(executeBrowserAgentTool('__proto__', {}, null)).rejects.toMatchObject({ status: 404 })
})

it('validates tool input before reaching the shared service', async () => {
  ownRoster.mockClear()
  await expect(executeBrowserAgentTool('get_my_roster', { id: '' }, 'player-1')).rejects.toMatchObject({ status: 400 })
  expect(ownRoster).not.toHaveBeenCalled()
})

it('makes and edits only private groups, and refuses an assistant asking for a wider one', async () => {
  const group = { name: 'Friday', description: '' }
  await executeBrowserAgentTool('create_group', { ...group, memberIds: ['friend-1'] }, 'player-1')
  expect(createGroup).toHaveBeenLastCalledWith('player-1', {
    ...group,
    memberIds: ['friend-1'],
    visibility: 'private',
    admission: 'automatic',
  })
  expect(capture).toHaveBeenLastCalledWith(
    expect.objectContaining({ event: 'group_created', properties: expect.objectContaining({ members: 1 }) }),
  )
  await executeBrowserAgentTool('update_group', { ...group, token: 'group-token', visibility: 'private' }, 'player-1')
  expect(updateGroup).toHaveBeenLastCalledWith('group-token', 'player-1', group)
  for (const wider of [{ visibility: 'public' }, { admission: 'approval' }])
    for (const [tool, input] of [['create_group', group] as const, ['update_group', { ...group, token: 'group-token' }] as const])
      await expect(executeBrowserAgentTool(tool, { ...input, ...wider }, 'player-1')).rejects.toMatchObject({ status: 400 })
  expect([createGroup, updateGroup].map((call) => call.mock.calls.length)).toEqual([1, 1])
})

it('returns the same source-unavailable result through the browser adapter', async () => {
  expect(await executeBrowserAgentTool('get_reference', { id: 'missing' }, null)).toMatchObject({ isError: true })
})

it('returns shared MCP resource text through the browser adapter', async () => {
  expect(await executeBrowserAgentTool('get_reference_status', {}, null)).toEqual({
    content: [{ type: 'text', text: '{\n  "available": false\n}' }],
  })
})

it('returns the shared rules-question prompt through the browser adapter', async () => {
  const result = await executeBrowserAgentTool('answer_rules_question', { question: 'Can this unit move?', faction: 'Marines' }, null)
  expect(result.content[0]).toMatchObject({ text: expect.stringContaining('First use search_reference with faction Marines') })
})

it('preserves schema defaults in execution and publishes input JSON schemas', async () => {
  const tools = await browserAgentDescriptors()
  expect(tools.find((tool) => tool.name === 'save_roster')!.inputSchema).toMatchObject({
    type: 'object',
    properties: { visibility: { default: 'private' } },
  })
})

it('publishes the bounded custom points budget beside the battle size in the roster schema', async () => {
  const tools = await browserAgentDescriptors()
  expect(tools.find((tool) => tool.name === 'save_roster')!.inputSchema).toMatchObject({
    properties: { pointsBudget: { anyOf: [{ type: 'integer', minimum: 500, maximum: 10_000 }, { type: 'null' }] } },
  })
})

it('prepares a visibility change with the owned roster name', async () => {
  expect(await prepareBrowserAgentWrite('set_roster_visibility', { id: 'roster-1', visibility: 'public' }, 'player-1')).toEqual({
    input: '{"id":"roster-1","visibility":"public"}',
    summary: 'Make “My army” public.',
  })
})

it('prepares a deletion naming the owned roster it removes', async () => {
  expect((await prepareBrowserAgentWrite('delete_roster', { id: 'roster-1' }, 'player-1')).summary).toBe('Permanently delete “My army”.')
})

it('prepares a variant naming the visibility it will be saved with', async () => {
  expect((await prepareBrowserAgentWrite('copy_roster', { id: 'roster-1', variant: true }, 'player-1')).summary).toBe(
    'Save a variant of “My army” to your rosters. Visibility: public.',
  )
})

it('pins the visibility and the version a copy of a version shows, whatever the agent sent beside them', async () => {
  const proposal = await prepareBrowserAgentWrite('copy_roster_version', { id: 'roster-1:1', versionKey: 'forged' }, 'player-1')
  expect(proposal.summary).toBe('Save a version of “My army” as a roster of its own. Visibility: public.')
  // The player's default can change, and the version too, before they approve; the copy runs with what they saw.
  expect(JSON.parse(proposal.input)).toEqual({
    id: 'roster-1:1',
    visibility: 'public',
    versionKey: createHash('sha256').update('{"name":"My army"}').digest('hex'),
  })
})

it('names the opponent when an agent starts a hidden-list game’s battle', async () => {
  expect((await prepareBrowserAgentWrite('start_event_battle', { token: 'event-1', opponentId: 'opponent-1' }, 'player-1')).summary).toBe(
    'Start a battle against Ada in this hidden-list game.',
  )
})

it('refuses to prepare a change for a different account', async () => {
  await expect(
    prepareBrowserAgentWrite('set_roster_visibility', { id: 'roster-1', visibility: 'public' }, 'player-2'),
  ).rejects.toMatchObject({ status: 401 })
})

it('does not prepare changes to rosters the player cannot read', async () => {
  ownRoster.mockResolvedValueOnce(null)
  await expect(
    prepareBrowserAgentWrite('set_roster_visibility', { id: 'roster-1', visibility: 'public' }, 'player-1'),
  ).rejects.toMatchObject({ status: 404 })
})

it('keeps the complete battle schema refinements on the browser path', async () => {
  await expect(executeBrowserAgentTool('create_battle', { allyId: 'ally-1' }, 'player-1')).rejects.toMatchObject({ status: 400 })
})

it.each([['2261-79a5-19d9-1668', '2261-79a5-19d9-1668']])('executes approved browser input on %s as %s', async (catalogueId, expected) => {
  saveOwnedRoster.mockResolvedValueOnce({ id: 'roster-1', updatedAt: 1 })
  const input = { name: 'Army', catalogueId, detachmentIds: ['3caf-c168-c372-51b1'], disposition: null, limit: 1000, picks: [], prep: null }
  const proposal = await prepareBrowserAgentWrite('save_roster', input, 'player-1')
  ownRoster.mockResolvedValueOnce({ ...input, id: 'roster-1' })
  await executeBrowserAgentTool('save_roster', JSON.parse(proposal.input), 'player-1')
  expect(saveOwnedRoster).toHaveBeenLastCalledWith('player-1', expect.objectContaining({ catalogueId: expected }))
})

it('names a borrowed roster when approving an event seal', async () => {
  usableRoster.mockResolvedValueOnce({ roster: { id: 'loan', name: 'Lent army' }, lentBy: { userId: 'friend' } })
  const result = await prepareBrowserAgentWrite('submit_event_roster', { token: 'cup', rosterId: 'loan' }, 'player-1')
  expect(result.summary).toBe('Seal “Lent army” as your list for this hidden-list game.')
})
