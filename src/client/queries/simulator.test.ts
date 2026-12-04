import { QueryClient } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { combatantDatasheetsRead } from '../functions'
import { combatantDatasheetsQuery } from './simulator'

vi.mock('../functions', () => ({
  combatantDatasheetRead: vi.fn(),
  combatantDatasheetsRead: vi.fn(),
  combatLoadouts: vi.fn(),
  combatUnits: vi.fn(),
  recentMatchups: vi.fn(),
}))

it('keeps a battle army’s answer this device gave in the server’s place only until it can read it again', async () => {
  const client = new QueryClient()
  const options = combatantDatasheetsQuery({
    catalogueId: 'cat',
    detachmentIds: [],
    picks: [{ entryId: 'squad' }],
    pickIndices: [0],
    inactivePicks: [],
    battle: { token: 'token', playerId: 'bob', fieldedAt: 3 },
  })
  const staleTime = options.staleTime as (query: { queryHash: string }) => number
  const freshFor = async (fallback: boolean) => {
    vi.mocked(combatantDatasheetsRead).mockResolvedValueOnce({ answer: [], fallback })
    await client.query({ ...options, staleTime: 0 })
    return staleTime(client.getQueryCache().find({ queryKey: options.queryKey })!)
  }
  // Offline, the device answers and the answer goes stale at once, so reconnecting reads the battle's freeze.
  expect([await freshFor(true), await freshFor(false)]).toEqual([0, Infinity])
})
