import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { narrowing } from '../../../core/winningListCounts'
import { countedDimension } from '../../components/FilterBar'
import { ungrouped } from '../../components/SearchableSelect'
import { MostTaken, pressedFacet } from './MostTaken'
import { tournamentShares } from './tournamentShares'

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

it('counts beside one choice as pressing beside it narrows, and leaves any of several alone', () => {
  const several = { in: ['a', 'b'], out: [] }
  expect(narrowing({ unit: { in: ['gretchin'], out: [] }, detachment: several, q: 'x' })).toEqual({
    unit: { all: true, in: ['gretchin'], out: [] },
    detachment: several,
    q: 'x',
  })
})

it.each([
  [8, 'Most taken units', 'Aberrants, taken by 6 lists'],
  [20, 'Most taken units of 20 lists', 'Aberrants, taken by 30% of lists'],
])('names what a faction with %i lists takes', (lists, title, named) => {
  const items = [
    { label: 'Aberrants', value: 'aberrants' },
    { label: 'Goliath Truck', value: 'truck' },
  ]
  const unit = countedDimension({ key: 'unit', label: 'Unit', groups: ungrouped(items) }, { aberrants: 6 }, 'None', tournamentShares(lists))
  const html = renderToStaticMarkup(
    createElement(MostTaken, { dimensions: [unit], value: { faction: { in: ['genestealer-cults'], out: [] } }, onChange: () => {} }),
  )
  expect(html).toContain(`aria-label="${title}"`)
  expect(html).toContain(`aria-label="${named}"`)
  expect(html).not.toContain('Goliath Truck')
})
