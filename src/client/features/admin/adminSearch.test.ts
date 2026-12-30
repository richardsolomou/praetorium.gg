import { describe, expect, it } from 'vitest'
import { readAdminSearch } from './adminSearch'

describe('readAdminSearch', () => {
  it('keeps a bookmarked tab, search and order', () => {
    expect(readAdminSearch({ tab: 'photos', q: 'kieran', sort: 'seen' })).toEqual({ tab: 'photos', q: 'kieran', sort: 'seen' })
  })

  it('reads a numeric search as text', () => {
    expect(readAdminSearch({ q: 42 })).toEqual({ q: '42' })
  })

  it('overrides a tab and order an old address still names, which the router would otherwise keep', () => {
    expect(readAdminSearch({ tab: 'leaderboard', q: 'kieran', sort: 'battles' })).toStrictEqual({
      tab: undefined,
      q: 'kieran',
      sort: undefined,
    })
  })
})
