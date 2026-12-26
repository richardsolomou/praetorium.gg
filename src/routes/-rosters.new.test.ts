import { QueryClient } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { factionIndexQuery, favouriteFactionsQuery, meQuery } from '../client/queries'
import { Route } from './rosters.new'

const favouriteFactions = vi.hoisted(() => vi.fn<() => Promise<string[]>>())
vi.mock('../client/functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../client/functions')>()),
  favouriteFactions,
}))

const load = async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(meQuery().queryKey, null)
  queryClient.setQueryData(factionIndexQuery().queryKey, { factions: [] } as never)
  await (Route.options.loader as unknown as (input: unknown) => Promise<void>)({ context: { queryClient } })
  return queryClient.getQueryData(favouriteFactionsQuery().queryKey)
}

// Braces, since Vitest calls a function returned from here after the test, and `mockReset` returns the mock.
beforeEach(() => {
  favouriteFactions.mockReset()
})

it('holds the page until favourites are in, so they never push the list down', async () => {
  favouriteFactions.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(['orks']), 0)))
  expect(await load()).toEqual(['orks'])
})

it('opens without favourites when they cannot be read', async () => {
  favouriteFactions.mockRejectedValue(new Error('offline'))
  expect(await load()).toBeUndefined()
})
