import { expect, it } from 'vitest'
import { armyAddressing } from './armyAddress'

const addressing = armyAddressing([
  {
    id: 'mfm-1-7~4ef9-15ce',
    slug: 'mfm-1-7~4ef9-15ce',
    displayName: 'Blood Angels',
    isDefault: true,
    detachments: [
      { id: '549e-86b2', name: 'Liberator Assault Group' },
      { id: 'aa86-1617', name: "Angel's Wrath" },
    ],
  },
])

it('reads Detachment slugs as the IDs the filters take', () => {
  expect(addressing.read({ detachment: '*liberator-assault-group,!angels-wrath' }).detachment).toBe('*549e-86b2,!aa86-1617')
})

it('writes a chosen Detachment by its slug', () => {
  expect(addressing.write('detachment', { in: ['549e-86b2'], out: ['aa86-1617'], all: true })).toBe(
    '*liberator-assault-group,!angels-wrath',
  )
})

it('reads the IDs older links hold', () => {
  expect(addressing.read({ faction: 'mfm-1-7%7E4ef9-15ce', against: '!mfm-1-7~4ef9-15ce', detachment: '549e-86b2' })).toEqual({
    faction: 'blood-angels',
    against: '!blood-angels',
    detachment: '549e-86b2',
  })
})
