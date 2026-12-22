import { describe, expect, it } from 'vitest'
import { points, shelfOf } from './catalogue.fixtures'
import { booksOffering } from '../shared/pickerUnits'

describe('the books that offer a datasheet', () => {
  const shelf = shelfOf(
    {
      selectionEntries: [
        { id: 'squad', name: 'Squad', type: 'unit', costs: points(70) },
        { id: 'old', name: 'Land Speeder [Legends]', type: 'unit', costs: points(60) },
      ],
    },
    { selectionEntries: [{ id: 'other', name: 'Other Squad', type: 'unit', costs: points(80) }] },
  )

  it('exclude a book the catalogue does not hold', () => {
    expect(booksOffering(shelf, 'squad', ['retired'])).toEqual([])
  })
})
