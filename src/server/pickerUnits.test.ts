import { expect, it } from 'vitest'
import { booksOffering } from '../shared/pickerUnits'
import { intercessorSquad, spaceMarines, vsOnlyCatalogue } from './vsOnly.fixtures'

it('leaves a book the catalogue does not hold out of the books that offer a datasheet', () => {
  expect(booksOffering(vsOnlyCatalogue(), intercessorSquad.entryId, [spaceMarines.catalogueId, 'retired'])).toEqual([
    spaceMarines.catalogueId,
  ])
})
