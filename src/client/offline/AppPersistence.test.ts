import { afterEach, expect, it } from 'vitest'
import { setLiveProductRefresh } from '../liveProductRefresh'
import { RECENT_ANSWER_MS, refreshesSavedQuery } from './AppPersistence'

afterEach(() => setLiveProductRefresh(false))

const now = 1_000_000
const answered = (queryKey: readonly unknown[], dataUpdatedAt = 0) => ({ queryKey, state: { dataUpdatedAt } })

it('asks for a saved battle again when saved screens refresh', () => {
  expect(refreshesSavedQuery(answered(['battle', 'token']), now)).toBe(true)
})

it('keeps a saved roster price when saved screens refresh, since its key holds every input', () => {
  expect(refreshesSavedQuery(answered(['price', 'catalogue', [], null, 1000, [], null, [], 'unit-limits', []]), now)).toBe(false)
})

it('keeps a saved list the service answered moments ago', () => {
  expect(refreshesSavedQuery(answered(['battles'], now - RECENT_ANSWER_MS + 1), now)).toBe(false)
})

it('asks again for a saved list answered before that', () => {
  expect(refreshesSavedQuery(answered(['battles'], now - RECENT_ANSWER_MS), now)).toBe(true)
})

it('leaves what live updates keep current to them, and still asks for an open battle’s saved copy', () => {
  setLiveProductRefresh(true)
  expect([['battles'], ['battle', 'token']].map((key) => refreshesSavedQuery(answered(key), now))).toEqual([false, true])
})
