import { expect, test } from 'vitest'
import { takenBy } from './listPopularity'

const unit = (id: string) => ({ id, name: id })

test('counts a list once for a thing it takes twice, most lists first and then by name', () => {
  const lists = [[unit('warriors'), unit('warriors')], [unit('wraiths'), unit('immortals')], [unit('wraiths')]]

  expect(takenBy(lists, (list) => list).map(({ id, lists: count }) => [id, count])).toEqual([
    ['wraiths', 2],
    ['immortals', 1],
    ['warriors', 1],
  ])
})
