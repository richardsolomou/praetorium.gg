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
  mocks.counts.mockClear()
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

it('walks a feed too large to count once a minute, not once per filter in its period', async () => {
  mocks.counts.mockResolvedValue(null)
  await counts(true, [], { period: '30d' })
  await counts(true, [], { period: '30d', status: { in: ['finished'], out: [] } })
  await counts(true, [], { period: '7d' })

  expect(mocks.counts).toHaveBeenCalledTimes(2)
})
