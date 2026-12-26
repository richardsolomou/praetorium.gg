import { expect, it } from 'vitest'
import { Route } from './rosters.index'

const validate = Route.options.validateSearch as (search: Record<string, unknown>) => Record<string, unknown>

it('keeps source, faction and tournament record filters in Discover', () => {
  const search = { view: 'discover', source: 'played,tournament', faction: 'orks', record: 'undefeated' }
  expect(validate(search)).toEqual(search)
})

it('keeps Trending in the Discover address', () => {
  expect(validate({ view: 'discover', order: 'trending', source: 'community' })).toEqual({
    view: 'discover',
    order: 'trending',
    source: 'community',
  })
})
