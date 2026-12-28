import { expect, it, vi } from 'vitest'

const { sealedEvent, createSealedEventBattle } = vi.hoisted(() => ({ sealedEvent: vi.fn(), createSealedEventBattle: vi.fn() }))
vi.mock('./productActions', () => ({ productActions: { createSealedEventBattle } }))
vi.mock('./servedVsData', () => ({ servedVsDataSummaries: async () => null }))
vi.mock('./app', () => ({
  app: () => ({
    service: {
      sealedEventService: { sealedEvent },
      sealedEventBattlesService: { sealedEventBattles: async () => ({ battles: [], nextCursor: null }) },
    },
    telemetry: { posthog: { capture: vi.fn() } },
    rulesFor: async () => null,
    battleFactionsFor: async () => [],
  }),
}))

import { AgentTools } from './agentTools'
import { registerOrganisedPlayTools } from './organisedPlayTools'

const entry = (userId: string, extra: object = {}) => ({
  userId,
  name: userId,
  status: 'accepted',
  submitted: true,
  rosterName: null,
  army: null,
  armyFaction: null,
  teamId: null,
  requiredLimit: 2000,
  dispositionOwed: false,
  warlordOwed: false,
  team: null,
  ...extra,
})

const game = (extra: object = {}) => ({
  token: 'game',
  eventToken: 'game',
  group: { token: 'group', name: 'Tuesdays' },
  organizer: false,
  format: '1v1',
  rosterLimit: 2000,
  allowances: [],
  revealedAt: 1,
  pointsBudget: null,
  soloPoints: null,
  allyPoints: null,
  sharedPoints: false,
  playsAt: null,
  sealBy: null,
  entries: [entry('player-1'), entry('opponent')],
  ...extra,
})

function call(name: string, input: object) {
  const tools = new AgentTools()
  registerOrganisedPlayTools(tools, 'player-1')
  return tools.execute(name, input)
}

it('shows no opponent’s list before the reveal, even when one is read', async () => {
  sealedEvent.mockResolvedValueOnce(
    game({
      revealedAt: null,
      entries: [entry('player-1'), entry('opponent', { rosterName: 'Secret list', army: { name: 'Secret list', detachments: [] } })],
    }),
  )
  const result = await call('get_my_event', { token: 'game' })
  expect(JSON.stringify(result)).not.toContain('Secret list')
})

it('passes a sealed league fixture key to the battle start service', async () => {
  createSealedEventBattle.mockResolvedValueOnce({ token: 'battle-1' })
  await call('start_event_battle', { token: 'sealed-lists', opponentId: 'opponent', fixtureKey: 'fixture-1' })
  expect(createSealedEventBattle).toHaveBeenLastCalledWith(
    'player-1',
    expect.objectContaining({ token: 'sealed-lists', opponentId: 'opponent', fixtureKey: 'fixture-1' }),
  )
})
