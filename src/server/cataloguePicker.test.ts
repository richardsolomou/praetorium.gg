import { expect, it } from 'vitest'
import { pickerSteps, pickerUnitsFor } from '../shared/pickerUnits'
import { unitsIn } from '../shared/cataloguePicker'
import { intercessorSquad, spaceMarines, vsOnlyCatalogue } from './vsOnly.fixtures'

const { catalogueId } = spaceMarines

it('lists every unit when a request reads a list the background build has started', () => {
  const started = vsOnlyCatalogue()
  const construction = pickerSteps(started, catalogueId)
  construction.next()
  construction.next()
  expect(pickerUnitsFor(started, null, catalogueId, '').map((unit) => unit.id)).toEqual([intercessorSquad.entryId])
})

it('reuses the unconditional cache for unknown detachment IDs', () => {
  const book = vsOnlyCatalogue()
  const [squad] = unitsIn(book, catalogueId, '')
  expect(squad?.id).toBe(intercessorSquad.entryId)
  expect(unitsIn(book, catalogueId, '', { detachmentIds: ['unknown'] })[0]).toBe(squad)
})
