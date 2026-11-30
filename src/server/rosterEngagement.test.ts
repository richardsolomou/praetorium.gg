import { createHash } from 'node:crypto'
import { Timestamp } from 'spacetimedb'
import { expect, it, vi } from 'vitest'
import { DAY_MS } from '../core/listFilter'
import { MODULE_URL, moduleFetch } from './moduleFetch.fixtures'
import { SpacetimeOperator } from './spacetimeOperator'

const env = vi.hoisted((): Record<string, string> => ({}))
vi.mock('spacetime:sys@2.2', async (original) => ({ ...(await original<object>()), env_get: (key: string) => env[key] ?? null }))

const digest = (value: string) => createHash('sha256').update(value).digest('hex')
function fixture() {
  const { host, request } = moduleFetch(env, 'https://praetorium.test/api/auth', 20 * DAY_MS)
  const operator = new SpacetimeOperator(MODULE_URL, 'praetorium', 'operator', request)
  const at = (days: number) => host.clock.set(new Timestamp(BigInt(days * DAY_MS) * 1_000n))
  const record = (id: string, reader: string, kept = false) =>
    operator.recordRosterEngagement(digest(id), digest(reader), JSON.stringify({ source: 'community', id }), kept)
  return { at, operator, record }
}

it('deduplicates repeat opens, ranks recent reuse first, and removes a deleted reader', async () => {
  const { at, operator, record } = fixture()
  for (const reader of ['a', 'b', 'c']) await record('older', reader, true)
  at(26)
  await record('recent', 'a', true)
  await record('recent', 'b')
  await record('recent', 'b')
  const ranked = (await operator.rankedRosterActivity(null)).map(({ list }) => list.id)
  const before = await operator.rosterEngagementCounts([digest('recent')])
  await operator.deleteRosterEngagement(digest('b'))
  const after = await operator.rosterEngagementCounts([digest('recent')])
  expect({ ranked, before, after }).toEqual({
    ranked: ['recent', 'older'],
    before: [{ keeps: 1, opens: 1 }],
    after: [{ keeps: 1, opens: 0 }],
  })
})

it('keeps ranking pages on the original clock and excludes expired activity from current counts', async () => {
  const { at, operator, record } = fixture()
  for (let index = 0; index < 50; index++) await record(String(index), 'reader', true)
  const first = await operator.rankedRosterActivity(null)
  at(20.5)
  const next = await operator.rankedRosterActivity(first.at(-1)!.cursor)
  at(34)
  const current = await operator.rosterEngagementCounts([digest('0')])
  expect({ ids: new Set([...first, ...next].map(({ list }) => list.id)).size, next: next.length, current }).toEqual({
    ids: 50,
    next: 2,
    current: [null],
  })
})
