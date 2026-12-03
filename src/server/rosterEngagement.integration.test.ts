import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DAY_MS } from '../core/listFilter'
import { freshDatabase } from '../db/testDatabase'
import { ProductOperator } from './productOperator'

const digest = (value: string) => createHash('sha256').update(value).digest('hex')

describe.skipIf(!process.env.DATABASE_URL)('roster engagement', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let operator: ProductOperator
  // The store stamps engagement with the server clock, so only Date is faked and the database driver's timers still run.
  const at = (days: number) => vi.setSystemTime(days * DAY_MS)
  const record = (id: string, reader: string, kept = false) =>
    operator.recordRosterEngagement(digest(id), digest(reader), JSON.stringify({ source: 'community', id }), kept)
  beforeEach(async () => {
    fresh = await freshDatabase()
    operator = new ProductOperator(fresh.database)
    vi.useFakeTimers({ toFake: ['Date'] })
    at(20)
  })
  afterEach(async () => {
    vi.useRealTimers()
    await fresh?.close()
  })

  it('deduplicates repeat opens, ranks recent reuse first, and removes a deleted reader', async () => {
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
})
