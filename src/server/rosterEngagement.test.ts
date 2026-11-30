import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { DAY_MS } from '../core/listFilter'
import { rosterEngagementStore } from './rosterEngagement'

it('ranks recent reuse first and breaks ties with unique opens', () => {
  let now = 20 * DAY_MS
  const database = new DatabaseSync(':memory:')
  const store = rosterEngagementStore(database, 'test-secret', () => now)
  const list = (id: string) => ({ source: 'community' as const, id })
  store.record(list('older'), 'first', 'keep')
  store.record(list('older'), 'second', 'keep')
  store.record(list('older'), 'third', 'keep')

  now += 6 * DAY_MS
  store.record(list('recent'), 'first', 'keep')
  store.record(list('recent-with-open'), 'first', 'keep')
  store.record(list('recent-with-open'), 'second', 'open')
  for (let index = 0; index < 10; index++) {
    store.record(list('many-opens'), String(index), 'open')
    store.record(list('one-open'), 'same-reader', 'open')
  }

  const ranked = store.ranked(null).map(({ list: target, engagement: { keeps, opens } }) => [target.id, keeps, opens])
  database.close()
  expect(ranked).toEqual([
    ['recent-with-open', 1, 1],
    ['recent', 1, 0],
    ['older', 3, 0],
    ['many-opens', 0, 10],
    ['one-open', 0, 1],
  ])
})

it('keeps the ranking window fixed across cursor pages', () => {
  let now = 20 * DAY_MS
  const database = new DatabaseSync(':memory:')
  const store = rosterEngagementStore(database, 'test-secret', () => now)
  for (let index = 0; index < 50; index++) {
    store.record({ source: 'community', id: String(index) }, 'one-reader', 'keep')
  }
  const first = store.ranked(null)
  now += 14 * DAY_MS
  const next = store.ranked(first.at(-1)!.cursor)
  const current = store.ranked(null)
  database.close()
  expect({ next: next.length, unique: new Set([...first, ...next].map(({ list }) => list.id)).size, current }).toEqual({
    next: 2,
    unique: 50,
    current: [],
  })
})

it('counts a visitor browser once per requested source and omits lists without activity', () => {
  const database = new DatabaseSync(':memory:')
  const store = rosterEngagementStore(database, 'test-secret', () => 20 * DAY_MS)
  const community = { source: 'community', id: 'a'.repeat(32) } as const
  const tournament = { source: 'tournament', id: community.id } as const
  const unengaged = { source: 'community', id: 'unengaged' } as const
  store.record(community, 'visitor:first', 'open')
  store.record(community, 'visitor:first', 'open')
  store.record(tournament, 'player', 'keep')

  const activity = store.activity([tournament, unengaged, community])
  const keys = activity.map(({ key }) => key)
  const counts = store.readActivity([...keys, keys[0]!.split('.')[0]!])
  database.close()
  expect(counts).toEqual([{ keeps: 1, opens: 0 }, undefined, { keeps: 0, opens: 1 }, undefined])
})
