import { onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query'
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
    battle: { token: 'token', playerId: 'bob', rosterSeq: 3 },
  })
  const staleTime = options.staleTime as (query: { queryHash: string }) => number
  const freshFor = async (fallback: boolean) => {
    vi.mocked(combatantDatasheetsRead).mockResolvedValueOnce({ answer: [], fallback, pending: false })
    await client.query({ ...options, staleTime: 0 })
    return staleTime(client.getQueryCache().find({ queryKey: options.queryKey })!)
  }
  // Offline, the device answers and the answer goes stale at once, so reconnecting reads the battle's freeze.
  expect([await freshFor(true), await freshFor(false)]).toEqual([0, Infinity])
})

it('reads a battle army again from the server once a device that answered it offline reconnects', async () => {
  // The app's own default, which turns reconnect refetches off unless a query asks for them.
  const client = new QueryClient({ defaultOptions: { queries: { networkMode: 'always', retry: false } } })
  const read = vi.mocked(combatantDatasheetsRead)
  read.mockReset()
  read
    .mockResolvedValueOnce({ answer: [], fallback: true, pending: false })
    .mockResolvedValue({ answer: [], fallback: false, pending: false })
  const observer = new QueryObserver(
    client,
    combatantDatasheetsQuery({
      catalogueId: 'cat',
      detachmentIds: [],
      picks: [{ entryId: 'squad' }],
      pickIndices: [0],
      inactivePicks: [],
      battle: { token: 'token', playerId: 'bob', rosterSeq: 3 },
    }),
  )
  // As the app's provider does: only a mounted client hears the connection come back.
  client.mount()
  const unsubscribe = observer.subscribe(() => {})
  try {
    // The device's answer has landed, and gone stale at once, before the connection drops and comes back.
    await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true))
    expect(read).toHaveBeenCalledTimes(1)
    onlineManager.setOnline(false)
    onlineManager.setOnline(true)
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  } finally {
    unsubscribe()
    client.unmount()
    client.clear()
  }
})

it('keeps reading a battle army whose freeze is still to come, across a device’s answer, until the server settles it', async () => {
  const client = new QueryClient()
  const options = combatantDatasheetsQuery({
    catalogueId: 'cat',
    detachmentIds: [],
    picks: [{ entryId: 'squad' }],
    pickIndices: [0],
    inactivePicks: [],
    battle: { token: 'token', playerId: 'bob', rosterSeq: 4 },
  })
  const refetchInterval = options.refetchInterval as (query: { queryHash: string }) => number | false
  const pollingAfter = async (read: { answer: null[]; fallback: boolean; pending: boolean }) => {
    vi.mocked(combatantDatasheetsRead).mockResolvedValueOnce(read)
    await client.query({ ...options, staleTime: 0 })
    return refetchInterval(client.getQueryCache().find({ queryKey: options.queryKey })!)
  }
  // The server reads none of the army's units yet says its freeze is to come, then the device answers offline, then the
  // server answers with the freeze landed.
  expect([
    await pollingAfter({ answer: [null], fallback: false, pending: true }),
    await pollingAfter({ answer: [null], fallback: true, pending: false }),
    await pollingAfter({ answer: [null], fallback: false, pending: false }),
  ]).toEqual([30_000, 30_000, false])
})
