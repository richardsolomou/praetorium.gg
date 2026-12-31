import { QueryClient } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'

const profile = vi.hoisted(() => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: false })
  return { read: () => Promise.reject<unknown>(new TypeError('Failed to fetch')) }
})
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  playerProfile: () => profile.read(),
  homeRosters: () => Promise.reject(new TypeError('Failed to fetch')),
}))
vi.mock('../../../server/functions', () => ({ listGroups: async () => Promise.reject(new TypeError('Failed to fetch')) }))
vi.mock('../../../server/functions/offline', () => ({}))
vi.mock('../../nativeBridge', () => ({ nativeBridgeVersion: () => undefined }))
import { configureLocalRuntime } from '../../offline/localRuntime'
import { playerProfileQuery } from '../../queries'
import { battlesKey, homeRostersKey, meKey } from '../../queries/queryKeys'
import { loadHome } from './homeRouteData'

function seededClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(meKey(), { id: 'alice' })
  client.setQueryData(battlesKey(), { pages: [{ battles: [], nextCursor: null }], pageParams: [null] })
  client.setQueryData(homeRostersKey(), { count: 0, rosters: [] })
  configureLocalRuntime(client, () => {})
  return client
}

it.each([
  ['offline', false],
  ['online', true],
])('opens %s on the battles and rosters alone when no other read answers', async (_name, onLine) => {
  vi.stubGlobal('navigator', { onLine })
  await expect(loadHome(seededClient())).resolves.toEqual({ now: expect.any(Number) })
})

it.each([
  ['draws the record that answers in time', () => Promise.resolve({ record: 'alice' }), { record: 'alice' }],
  ['opens without a record that never answers', () => new Promise<never>(() => {}), undefined],
])('%s', async (_name, read, cached) => {
  profile.read = read
  const client = seededClient()
  await expect(loadHome(client)).resolves.toEqual({ now: expect.any(Number) })
  expect(client.getQueryData(playerProfileQuery('alice').queryKey)).toEqual(cached)
})

it('opens on the battles when the rosters cannot be read, which their own section then says', async () => {
  const client = seededClient()
  client.removeQueries({ queryKey: homeRostersKey() })
  await expect(loadHome(client)).resolves.toEqual({ now: expect.any(Number) })
})

it('leaves a player the server knows no roster of to the browser, whose device may hold their first', async () => {
  const client = seededClient()
  await loadHome(client)
  expect(client.getQueryData(homeRostersKey())).toBeUndefined()
})
