import { QueryClient } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'

vi.hoisted(() => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: false })
})
vi.mock('../../../server/functions', () => ({ listGroups: async () => Promise.reject(new TypeError('Failed to fetch')) }))
vi.mock('../../../server/functions/offline', () => ({}))
vi.mock('../../nativeBridge', () => ({ nativeBridgeVersion: () => undefined }))
import { configureLocalRuntime } from '../../offline/localRuntime'
import { battlesKey, homeRostersKey, meKey } from '../../queries/queryKeys'
import { loadHome } from './homeRouteData'

it.each([
  ['offline', false],
  ['online', true],
])('opens %s on the battles and rosters alone when no other read answers', async (_name, onLine) => {
  vi.stubGlobal('navigator', { onLine })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(meKey(), { id: 'alice' })
  client.setQueryData(battlesKey(), { pages: [{ battles: [], nextCursor: null }], pageParams: [null] })
  client.setQueryData(homeRostersKey(), { count: 0, rosters: [] })
  configureLocalRuntime(client, () => {})

  await expect(loadHome(client)).resolves.toEqual({ now: expect.any(Number) })
})
