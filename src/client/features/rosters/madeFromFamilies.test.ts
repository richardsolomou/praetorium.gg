import { describe, expect, it } from 'vitest'
import { madeFromFamilies } from './madeFromFamilies'

const list = (id: string, createdAt: number, madeFrom: string | null = null) => ({ id, createdAt, madeFrom })

describe('madeFromFamilies', () => {
  it('places each family where its first list falls, its lists oldest first and depth first', () => {
    const rosters = [
      list('loose', 1),
      list('second', 30, 'base'),
      list('base', 10),
      list('first', 20, 'base'),
      list('grandchild', 40, 'first'),
      list('from-elsewhere', 5, 'gone'),
    ]
    const families = madeFromFamilies(rosters)
    expect(families.ordered.map(({ roster, root }) => [roster.id, root.id])).toEqual([
      ['loose', 'loose'],
      ['base', 'base'],
      ['first', 'base'],
      ['grandchild', 'base'],
      ['second', 'base'],
      ['from-elsewhere', 'from-elsewhere'],
    ])
    expect(families.sizeOf(rosters[2]!)).toBe(4)
    expect(families.parentOf(rosters[4]!)?.id).toBe('first')
  })

  it('heads lists that name each other with the oldest, and keeps every list once', () => {
    const rosters = [list('later', 20, 'older'), list('older', 10, 'later'), list('copy', 30, 'later'), list('self', 5, 'self')]
    const families = madeFromFamilies(rosters)
    expect(families.ordered.map(({ roster, root }) => [roster.id, root.id])).toEqual([
      ['older', 'older'],
      ['later', 'older'],
      ['copy', 'older'],
      ['self', 'self'],
    ])
  })
})
