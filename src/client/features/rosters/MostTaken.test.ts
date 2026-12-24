import { expect, it } from 'vitest'
import { pressedFacet } from './MostTaken'

it('narrows to lists that take every name pressed, and lets one go on a second press', () => {
  const one = pressedFacet(undefined, 'gretchin')
  const two = pressedFacet(one, 'warboss')
  expect(two).toEqual({ all: true, in: ['gretchin', 'warboss'], out: [] })
  expect(pressedFacet(two, 'gretchin')).toEqual({ all: true, in: ['warboss'], out: [] })
  expect(pressedFacet(one, 'gretchin')).toEqual({ in: [], out: [] })
})

it('keeps a filter already asking for any of several that way', () => {
  expect(pressedFacet({ in: ['gretchin', 'warboss'], out: ['boyz'] }, 'boyz')).toEqual({ in: ['gretchin', 'warboss', 'boyz'], out: [] })
})
