import { afterEach, expect, it, vi } from 'vitest'
import { battleFeedCounts } from './battleFunctions'
import type { BattleFilter } from '../../core/battleFilter'

const mocks = vi.hoisted(() => ({
  counts: vi.fn<() => Promise<Record<string, Record<string, number>> | null>>(async () => ({ status: { finished: 1 } })),
  operations: [] as { resource: string }[],
}))
vi.mock('../../server/functions', () => ({ battleFeedCounts: mocks.counts }))
vi.mock('./construction', () => ({ localRules: () => null, loadLocalRules: async () => null }))
vi.mock('./localRuntime', () => ({
  localOwner: () => ({ id: 'alice' }),
  localEngine: () => ({ storage: { read: async () => ({ operations: mocks.operations }) } }),
}))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  mocks.operations = []
})

function counts(onLine: boolean, waiting: string[], filter: BattleFilter = {}) {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine })
  mocks.operations = waiting.map((resource) => ({ resource }))
  return battleFeedCounts({ data: { feed: { view: 'public' }, filter } })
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

it('answers a feed too large to count from memory for a minute, for any filter in its period', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  mocks.counts.mockResolvedValueOnce(null)
  expect(await counts(true, [], { period: '30d' })).toBeNull()

  expect(await counts(true, [], { period: '30d', status: { in: ['finished'], out: [] } })).toBeNull()
  expect(await counts(true, [], { period: '7d' })).toEqual({ status: { finished: 1 } })
  vi.setSystemTime(Date.now() + 60_000)
  expect(await counts(true, [], { period: '30d' })).toEqual({ status: { finished: 1 } })
})
