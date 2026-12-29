import { beforeEach, expect, it, vi } from 'vitest'

const { ownRoster, deleteRoster, copySavedRoster, copyRosterRevision, capture, counts, countsAs } = vi.hoisted(() => ({
  ownRoster: vi.fn(),
  deleteRoster: vi.fn(),
  copySavedRoster: vi.fn(),
  copyRosterRevision: vi.fn(),
  capture: vi.fn(),
  counts: { value: {} },
  countsAs: { value: {} },
}))
vi.mock('./saveOwnedRoster', () => ({ copySavedRoster, copyRosterRevision, saveOwnedRoster: vi.fn() }))
vi.mock('./servedVsData', () => ({ servedVsDataSummaries: async () => null }))
vi.mock('./app', () => ({
  app: () => ({
    service: {
      sealedEventService: { ownRoster },
      rosterService: {
        deleteRoster,
        collectionCounts: async () => counts.value,
        collectionProgress: async () => ({ warriors: { built: 20, painted: 10 } }),
        collectionCountsAs: async () => countsAs.value,
      },
    },
    telemetry: {
      posthog: {
        capture: (message: { distinctId: string; event: string; properties?: object }) =>
          capture(message.distinctId, message.event, message.properties),
      },
    },
    factionsFor: async () => null,
    collectionUnitsFor: async () => [
      {
        catalogueId: 'necrons',
        name: 'Necrons',
        units: [
          { id: 'warriors', slug: 'necron-warriors', name: 'Necron Warriors' },
          { id: 'immortals', slug: 'immortals', name: 'Immortals' },
        ],
      },
      { catalogueId: 'orks', name: 'Orks', units: [{ id: 'boyz', slug: 'boyz', name: 'Boyz' }] },
    ],
    // As without the tree: the simulator's shelves hold only what VS Data defines, whose ids list_units gives and an MCP
    // write saves, and the collection files every datasheet a player saved.
    combatUnitsFor: async () => [
      {
        catalogueId: 'necrons',
        name: 'Necrons',
        units: [{ id: 'vs-only-scarabs', slug: 'canoptek-scarab-swarms', name: 'Canoptek Scarab Swarms', vs: { pick: 'scarabs' } }],
      },
    ],
  }),
}))

import { AgentTools } from './agentTools'
import { registerRosterAccountTools } from './rosterAccountTools'
import { rosterActions } from './rosterActions'

beforeEach(() => {
  vi.clearAllMocks()
  counts.value = {}
  countsAs.value = {}
})

async function call(name: string, args: object) {
  const tools = new AgentTools()
  registerRosterAccountTools(tools, 'player-1')
  return tools.execute(name, args)
}

it('does not delete a roster the player does not own', async () => {
  ownRoster.mockResolvedValueOnce(null)
  const result = await call('delete_roster', { id: 'someone-elses' })
  expect([result.isError, deleteRoster.mock.calls.length]).toEqual([true, 0])
})

it('deletes an owned roster and reports it as an agent’s deletion', async () => {
  ownRoster.mockResolvedValueOnce({ id: 'roster-1', name: 'My army' })
  await call('delete_roster', { id: 'roster-1' })
  expect(capture).toHaveBeenLastCalledWith('player-1', 'roster_deleted', { delivery: 'direct', via: 'agent' })
})

it('refuses to copy a roster the player cannot open', async () => {
  copySavedRoster.mockResolvedValueOnce(null)
  expect((await call('copy_roster', { id: 'private-roster' })).isError).toBe(true)
})

it('copies a version with the visibility and content its approval pinned', async () => {
  copyRosterRevision.mockResolvedValueOnce(null)
  await expect(
    rosterActions.copyRevision('player-1', { id: 'list:2', name: 'Kept', visibility: 'unlisted', versionKey: 'read-key' }, 'agent'),
  ).rejects.toBeInstanceOf(Response)
  expect(copyRosterRevision).toHaveBeenCalledWith('player-1', 'list:2', 'Kept', { visibility: 'unlisted', versionKey: 'read-key' })
})

it('names each owned datasheet by the id list_units gives, with what it counts as', async () => {
  counts.value = { warriors: 20 }
  countsAs.value = { warriors: ['immortals'] }
  const result = await call('get_my_collection', { faction: 'necrons' })
  expect(result.structuredContent?.factions).toEqual([
    {
      catalogueId: 'necrons',
      name: 'Necrons',
      models: 20,
      datasheets: 1,
      entries: [
        {
          id: 'warriors',
          slug: 'necron-warriors',
          name: 'Necron Warriors',
          models: 20,
          built: 20,
          painted: 10,
          countsAs: [{ id: 'immortals', name: 'Immortals' }],
        },
      ],
    },
  ])
})

it('names what an entry counts as by a unit only VS Data defines, as list_units gives it', async () => {
  counts.value = { warriors: 20 }
  countsAs.value = { warriors: ['vs-only-scarabs', 'retired'] }
  const result = await call('get_my_collection', { faction: 'necrons' })
  expect(result.structuredContent?.factions).toMatchObject([
    {
      entries: [
        {
          countsAs: [
            { id: 'vs-only-scarabs', name: 'Canoptek Scarab Swarms' },
            { id: 'retired', name: 'A datasheet from earlier rules' },
          ],
        },
      ],
    },
  ])
})

it('answers a very large collection with faction totals until a faction is chosen', async () => {
  counts.value = Object.fromEntries(Array.from({ length: 201 }, (_, at) => [`retired-${at}`, 1]))
  const result = await call('get_my_collection', {})
  expect(result.structuredContent?.factions).toEqual([{ catalogueId: null, name: 'Earlier rules', models: 201, datasheets: 201 }])
})
