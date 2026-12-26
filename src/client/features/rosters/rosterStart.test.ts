import { expect, it } from 'vitest'
import { newRosterSearch } from './rosterStart'

it.each(['mission-pack', 'mission-matchup'])('keeps the bounded %s source of a new roster', (reference) => {
  expect(newRosterSearch({ reference })).toEqual({ reference })
})

it('drops unknown sources and sizes no list is built at', () => {
  expect(newRosterSearch({ reference: 'private mission name', limit: 1234 })).toEqual({})
  expect(newRosterSearch({ limit: '2000' })).toEqual({ limit: 2000 })
  // Combat Patrol, which has no points limit.
  expect(newRosterSearch({ limit: 0 })).toEqual({ limit: 0 })
})
