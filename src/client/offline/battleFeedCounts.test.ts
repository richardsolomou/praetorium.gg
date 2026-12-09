import { afterEach, expect, it, vi } from 'vitest'
import { battleFeedCounts } from './battleFunctions'

const mocks = vi.hoisted(() => ({
  counts: vi.fn(async () => ({ status: { finished: 1 } })),
  operations: [] as { resource: string }[],
}))
vi.mock('../../server/functions', () => ({ battleFeedCounts: mocks.counts }))
vi.mock('./construction', () => ({ localRules: () => null, loadLocalRules: async () => null }))
vi.mock('./localRuntime', () => ({ localEngine: () => ({ storage: { read: async () => ({ operations: mocks.operations }) } }) }))
afterEach(() => {
  vi.unstubAllGlobals()
  mocks.operations = []
})

function counts(onLine: boolean, waiting: string[]) {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine })
  mocks.operations = waiting.map((resource) => ({ resource }))
  return battleFeedCounts({ data: { feed: { view: 'mine' }, filter: {} } })
}

it('counts from the service while no battle work waits on this device', async () => {
  expect(await counts(true, ['roster:army'])).toEqual({ status: { finished: 1 } })
})

it.each([
  ['offline', false, []],
  ['with a battle waiting to sync', true, ['battle:token']],
])('gives no counts %s, which the service could not know of', async (_, onLine, waiting) => {
  expect(await counts(onLine, waiting)).toBeNull()
})
