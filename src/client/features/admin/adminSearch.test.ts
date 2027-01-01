import { describe, expect, it } from 'vitest'
import { readAdminSearch } from './adminSearch'

describe('readAdminSearch', () => {
  it('keeps a bookmarked tab, search and order', () => {
    expect(readAdminSearch({ tab: 'photos', q: 'kieran', sort: 'seen', order: 'asc' })).toEqual({
      tab: 'photos',
      q: 'kieran',
      sort: 'seen',
      order: 'asc',
    })
  })

  it('reads a numeric search as text', () => {
    expect(readAdminSearch({ q: 42 })).toEqual({ q: '42' })
  })

  it('overrides a tab and order an old address still names, which the router would otherwise keep', () => {
    expect(readAdminSearch({ tab: 'leaderboard', q: 'kieran', sort: 'battles' })).toStrictEqual({
      tab: undefined,
      q: 'kieran',
      sort: undefined,
      order: undefined,
    })
  })

  it('keeps a default sort the address names, which wins over the kept search', () => {
    expect(readAdminSearch({ sort: 'joined' }).sort).toBe('joined')
  })

  it('leaves out the direction a column starts with', () => {
    expect([readAdminSearch({ sort: 'name', order: 'asc' }).order, readAdminSearch({ sort: 'name', order: 'desc' }).order]).toEqual([
      undefined,
      'desc',
    ])
  })
})
