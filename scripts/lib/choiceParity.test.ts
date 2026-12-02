import { expect, it } from 'vitest'
import { abilitiesAgree, parityListing } from './choiceParity'

it('compares each book’s datasheet where books share one catalogue entry', () => {
  // The Ministorum Priest's one BSData entry stands for a datasheet in each of three books.
  const priest = (catalogueId: string, unitId: string) => ({ catalogueId, entryId: 'bae0-e71d-e269-e7af', unitId, own: true })
  const listing = parityListing([
    priest('sororitas', 'adepta-sororitas.ministorum-priest'),
    priest('militarum', 'astra-militarum.ministorum-priest'),
    priest('agents', 'imperial-agents.ministorum-priest'),
  ])
  expect([...listing.keys()].toSorted()).toEqual(['adepta-sororitas.ministorum-priest', 'astra-militarum.ministorum-priest', 'imperial-agents.ministorum-priest'])
})

it('agrees where VS Data’s sheet adds only the ability its selected wargear’s own record brings', () => {
  expect(abilitiesAgree(['Gun Drone'], [], new Set(['Gun Drone']))).toBe(true)
})

it('flags an ability VS Data’s sheet adds that the selected wargear’s own record does not bring', () => {
  expect(abilitiesAgree(['Gun Drone', 'Feel No Pain'], [], new Set(['Gun Drone']))).toBe(false)
})
