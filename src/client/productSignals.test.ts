import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  batchedInvalidation,
  coalescedBy,
  invalidateAdminProductQueries,
  invalidateSyncedQueries,
  productFamilies,
  publicProductFamilies,
} from './productSignals'

it('refreshes the home roster shelf and saved lists after a roster signal without reloading catalogue data', async () => {
  const client = new QueryClient()
  for (const key of ['home-rosters', 'saved-roster-summaries', 'saved-roster-changed-ids', 'faction-index']) {
    client.setQueryData([key], {})
  }
  client.setQueryData(['saved-roster-page', 'roster-1'], {})

  await batchedInvalidation(client)(productFamilies('rosters'))

  expect([
    client.getQueryState(['home-rosters'])?.isInvalidated,
    client.getQueryState(['saved-roster-summaries'])?.isInvalidated,
    client.getQueryState(['saved-roster-page', 'roster-1'])?.isInvalidated,
    client.getQueryState(['saved-roster-changed-ids'])?.isInvalidated,
    client.getQueryState(['faction-index'])?.isInvalidated,
  ]).toEqual([true, true, true, true, false])
})

it('refreshes plan lists and an open plan after a plan signal without reloading saved rosters', async () => {
  const client = new QueryClient()
  const keys = ['deployment-plans', 'deployment-plan', 'home-rosters']
  for (const key of keys) client.setQueryData([key], {})

  await batchedInvalidation(client)(productFamilies('deployment-plans'))

  expect(keys.map((key) => client.getQueryState([key])?.isInvalidated)).toEqual([true, true, false])
})

it('refreshes both sides of a friendship without reloading saved rosters', async () => {
  const client = new QueryClient()
  for (const key of ['friendships', 'friend-battles', 'opponents', 'player-search', 'home-rosters']) client.setQueryData([key], {})

  await batchedInvalidation(client)(productFamilies('friends'))

  expect(
    ['friendships', 'friend-battles', 'opponents', 'player-search', 'home-rosters'].map(
      (key) => client.getQueryState([key])?.isInvalidated,
    ),
  ).toEqual([true, true, true, true, false])
})

it('refreshes battle feeds and standings after a shared battle changes without refetching an open battle', async () => {
  const client = new QueryClient()
  for (const key of ['public-battles', 'battle', 'report', 'standings', 'home-rosters']) client.setQueryData([key], {})

  await batchedInvalidation(client)(publicProductFamilies('battles'))
  await batchedInvalidation(client)(publicProductFamilies('standings'))

  expect(
    ['public-battles', 'battle', 'report', 'standings', 'home-rosters'].map((key) => client.getQueryState([key])?.isInvalidated),
  ).toEqual([true, false, false, true, false])
})

it('refreshes public roster and sealed event readers without touching catalogue assets', async () => {
  const client = new QueryClient()
  for (const key of ['player-rosters', 'shared-roster', 'sealed-events', 'sealed-event', 'faction-index']) client.setQueryData([key], {})

  await batchedInvalidation(client)(publicProductFamilies('rosters'))
  await batchedInvalidation(client)(publicProductFamilies('sealed-events'))

  expect(
    ['player-rosters', 'shared-roster', 'sealed-events', 'sealed-event', 'faction-index'].map(
      (key) => client.getQueryState([key])?.isInvalidated,
    ),
  ).toEqual([true, true, true, true, false])
})

it('takes a roster out of public army discovery when its owner changes who can read it', async () => {
  const client = new QueryClient()
  client.setQueryData(['discovered-rosters', {}], {})

  await batchedInvalidation(client)(publicProductFamilies('rosters'))

  expect(client.getQueryState(['discovered-rosters', {}])?.isInvalidated).toBe(true)
})

it.each(['rosters', 'sealed-events'] as const)('refreshes sealed event roster sharing after a %s change', async (scope) => {
  const client = new QueryClient()
  const key = ['sealed-event-roster-sharing', 'tournament', 'event', 'owner']
  client.setQueryData(key, {})
  await batchedInvalidation(client)(productFamilies(scope))
  expect(client.getQueryState(key)?.isInvalidated).toBe(true)
})

it.each(['sealed-events', 'sealed-event', 'sealed-event-battle-options', 'friend-sealed-event-rosters'])(
  'rereads %s once the events a player may find change',
  async (family) => {
    const client = new QueryClient()
    client.setQueryData([family, 'token'], [])
    await batchedInvalidation(client)(productFamilies('sealed-events'))
    expect(client.getQueryState([family, 'token'])?.isInvalidated).toBe(true)
  },
)

it('refreshes opponent choices when a practice account is removed', async () => {
  const client = new QueryClient()
  client.setQueryData(['opponents'], [])
  client.setQueryData(['player-search', 'practice'], [])
  client.setQueryData(['faction-index'], {})

  await batchedInvalidation(client)(publicProductFamilies('opponents'))

  expect([
    client.getQueryState(['opponents'])?.isInvalidated,
    client.getQueryState(['player-search', 'practice'])?.isInvalidated,
    client.getQueryState(['faction-index'])?.isInvalidated,
  ]).toEqual([true, true, false])
})

it('refreshes admin counts after a private product change', async () => {
  const client = new QueryClient()
  client.setQueryData(['admin', 'users', 'richard'], [])
  client.setQueryData(['faction-index'], {})

  await invalidateAdminProductQueries(client, 'admin-users')

  expect([
    client.getQueryState(['admin', 'users', 'richard'])?.isInvalidated,
    client.getQueryState(['faction-index'])?.isInvalidated,
  ]).toEqual([true, false])
})

it('leaves standings to the standings signal when a seated player’s battle changes', async () => {
  const client = new QueryClient()
  for (const key of ['battles', 'standings', 'player-rankings']) client.setQueryData([key], {})

  await batchedInvalidation(client)(productFamilies('battles'))

  expect(['battles', 'standings', 'player-rankings'].map((key) => client.getQueryState([key])?.isInvalidated)).toEqual([true, false, false])
})

it('fetches an open query once when one write signals it through several scopes', async () => {
  const client = new QueryClient()
  const queryFn = vi.fn(async () => ({}))
  const unsubscribe = new QueryObserver(client, { queryKey: ['group', 'token'], queryFn, staleTime: Infinity }).subscribe(() => {})
  await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1))
  const invalidate = batchedInvalidation(client)

  void invalidate(productFamilies('sealed-events'))
  void invalidate(productFamilies('groups'))
  await invalidate(publicProductFamilies('groups'))
  unsubscribe()

  expect(queryFn).toHaveBeenCalledTimes(2)
})

describe('refreshes after local work syncs', () => {
  const invalidated = (client: QueryClient, keys: readonly (readonly unknown[])[]) =>
    keys.map((key) => client.getQueryState(key)?.isInvalidated ?? false)
  const seeded = (keys: readonly (readonly unknown[])[]) => {
    const client = new QueryClient()
    for (const key of keys) client.setQueryData(key, {})
    return client
  }

  it('refreshes saved rosters and sealed event entries after a roster save without reloading catalogue data, prices or settings', async () => {
    const keys = [
      ['roster-access', 'roster-1'],
      ['saved-roster-summaries'],
      ['outdated-sealed-event-entries', 'roster-1'],
      ['units', 'faction', 2000],
      ['price', 'faction'],
      ['release'],
      ['realtime-mode'],
      ['notification-settings'],
    ]
    const client = seeded(keys)

    await invalidateSyncedQueries(client, [{ id: crypto.randomUUID(), kind: 'saveRoster', resource: 'roster:roster-1' }])

    expect(invalidated(client, keys)).toEqual([true, true, true, false, false, false, false, false])
  })

  it('refreshes once when the same acknowledgement is reported twice', async () => {
    const client = seeded([['home-rosters']])
    const operation = { id: crypto.randomUUID(), kind: 'saveRoster', resource: 'roster:roster-1' }
    await invalidateSyncedQueries(client, [operation])
    client.setQueryData(['home-rosters'], {})

    await invalidateSyncedQueries(client, [operation])

    expect(client.getQueryState(['home-rosters'])?.isInvalidated).toBe(false)
  })

  it('refreshes the synced battle and its report without refetching another open battle', async () => {
    const keys = [['battle', 'battle-1'], ['report', 'battle-1'], ['battles'], ['battle', 'battle-2']]
    const client = seeded(keys)

    await invalidateSyncedQueries(client, [{ id: crypto.randomUUID(), kind: 'battleCommand', resource: 'battle:battle-1' }])

    expect(invalidated(client, keys)).toEqual([true, true, true, false])
  })

  it('refreshes only the collection after a collection change', async () => {
    const keys = [['collection'], ['collection-counts'], ['home-rosters'], ['favourite-factions']]
    const client = seeded(keys)

    await invalidateSyncedQueries(client, [{ id: crypto.randomUUID(), kind: 'setOwned', resource: 'query:["collection"]' }])

    expect(invalidated(client, keys)).toEqual([true, true, false, false])
  })

  it('refreshes every product reader for an unknown saved operation but still not catalogue data', async () => {
    const keys = [['home-rosters'], ['collection'], ['sealed-events'], ['faction-index']]
    const client = seeded(keys)

    await invalidateSyncedQueries(client, [{ id: crypto.randomUUID(), kind: 'futureAction', resource: 'future:1' }])

    expect(invalidated(client, keys)).toEqual([true, true, true, false])
  })
})

describe('coalesced signal refreshes', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('refreshes at once, then once more for every burst inside the window', async () => {
    const run = vi.fn()
    const refresh = coalescedBy(10_000, run)
    refresh('battles')
    await Promise.resolve()
    refresh('battles')
    refresh('battles')
    expect(run).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(10_000)
    expect(run).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(10_000)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('refreshes another scope without waiting', () => {
    const run = vi.fn()
    const refresh = coalescedBy(10_000, run)
    refresh('battles')
    refresh('standings')
    expect(run.mock.calls).toEqual([['battles'], ['standings']])
  })

  it('refreshes once for the signals a reconnect replays together', () => {
    const run = vi.fn()
    const refresh = coalescedBy(10_000, run)
    refresh('battles')
    refresh('battles')
    vi.advanceTimersByTime(10_000)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('drops a pending refresh when cancelled', async () => {
    const run = vi.fn()
    const refresh = coalescedBy(10_000, run)
    refresh('battles')
    await Promise.resolve()
    refresh('battles')
    refresh.cancel()
    vi.advanceTimersByTime(10_000)
    expect(run).toHaveBeenCalledTimes(1)
  })
})
