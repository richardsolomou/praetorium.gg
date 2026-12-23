// @vitest-environment happy-dom
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as functions from '../../server/functions'
import { discoverCountsQuery } from './rosters'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('counts a list published since the page opened without leaving the page', async () => {
  const client = new QueryClient()
  vi.spyOn(functions, 'discoverCounts')
    .mockResolvedValueOnce({ detachment: {} })
    .mockResolvedValue({ detachment: { published: 1 } })
  const observer = new QueryObserver(client, discoverCountsQuery({}))
  const leave = observer.subscribe(() => {})
  try {
    await vi.advanceTimersByTimeAsync(1_000)
    expect(observer.getCurrentResult().data).toEqual({ detachment: {} })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(observer.getCurrentResult().data).toEqual({ detachment: { published: 1 } })
  } finally {
    leave()
    client.clear()
  }
})
