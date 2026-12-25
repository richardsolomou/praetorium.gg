import { expect, it } from 'vitest'
import { Route } from './rosters.index'

const validate = Route.options.validateSearch as (search: Record<string, unknown>) => Record<string, unknown>

it('keeps a request for a new roster with the library filters', () => {
  expect(validate({ new: true, limit: 2000 })).toEqual({ new: true, limit: 2000 })
})

it.each([1, '1', 'yes'])('ignores a new roster request of %j', (value) => {
  expect(validate({ new: value })).toEqual({})
})

it('leaves a new roster request out of the friends and public views', () => {
  expect(validate({ new: true, view: 'public' })).toEqual({ view: 'public' })
})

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
