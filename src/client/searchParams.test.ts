import { expect, it } from 'vitest'
import { facetSearch, facetsOf } from './searchParams'

it('reads an address whose excluded mark names nothing as if the mark were not there', () => {
  expect(facetsOf({ unit: '!' }, ['unit'])).toEqual({})
  expect(facetSearch({ unit: '!' }, ['unit'])).toEqual({})
  expect(facetsOf({ unit: 'boyz,!' }, ['unit'])).toEqual({ unit: { in: ['boyz'], out: [] } })
  expect(facetsOf({ unit: '*boyz,!,!gretchin' }, ['unit'])).toEqual({ unit: { in: ['boyz'], out: ['gretchin'], all: true } })
})
