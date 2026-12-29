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
import { battlesKey, homeRostersKey } from '../../queries/queryKeys'
import { loadPlayerOverview } from './homeRouteData'

it('opens offline when the public games, events and groups were never saved', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(battlesKey(), { pages: [{ battles: [], nextCursor: null }], pageParams: [null] })
  client.setQueryData(homeRostersKey(), { count: 0, rosters: [] })
  configureLocalRuntime(client, () => {})

  await expect(loadPlayerOverview(client, 'alice')).resolves.toBeUndefined()
})
