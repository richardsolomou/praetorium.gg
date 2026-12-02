import { expect, it } from 'vitest'
import { abilitiesAgree, bearerSaveLines, parityListing } from './choiceParity'

it('compares each book’s datasheet where books share one catalogue entry', () => {
  // The Ministorum Priest's one BSData entry stands for a datasheet in each of three books.
  const priest = (catalogueId: string, unitId: string) => ({
    catalogueId,
    entryId: 'bae0-e71d-e269-e7af',
    unitId,
    own: true,
    direct: false,
  })
  const listing = parityListing([
    priest('sororitas', 'adepta-sororitas.ministorum-priest'),
    priest('militarum', 'astra-militarum.ministorum-priest'),
    priest('agents', 'imperial-agents.ministorum-priest'),
  ])
  expect([...listing.keys()].toSorted()).toEqual([
    'adepta-sororitas.ministorum-priest',
    'astra-militarum.ministorum-priest',
    'imperial-agents.ministorum-priest',
  ])
})

it('compares a datasheet by its own entry, not another book’s datasheet its catalogue takes in', () => {
  const listing = parityListing([
    { catalogueId: 'militarum', entryId: 'bae0-e71d-e269-e7af', unitId: 'astra-militarum.ministorum-priest', own: true, direct: false },
    { catalogueId: 'militarum', entryId: '1a39-2529-3722-60d3', unitId: 'astra-militarum.ministorum-priest', own: true, direct: true },
  ])
  expect(listing.get('astra-militarum.ministorum-priest')?.entryId).toBe('1a39-2529-3722-60d3')
})

it('agrees where VS Data’s sheet adds only the ability its selected wargear’s own record brings', () => {
  expect(abilitiesAgree(['Gun Drone'], [], new Set(['Gun Drone']))).toBe(true)
})

it('flags an ability VS Data’s sheet adds that the selected wargear’s own record does not bring', () => {
  expect(abilitiesAgree(['Gun Drone', 'Feel No Pain'], [], new Set(['Gun Drone']))).toBe(false)
})

const veteran = (toughness: string) => ({
  name: 'Deathwatch Veteran (Storm Shield)',
  values: [
    { name: 'M', value: '6"' },
    { name: 'T', value: toughness },
    { name: 'Sv', value: '3+' },
    { name: 'W', value: '2' },
    { name: 'Ld', value: '6+' },
    { name: 'OC', value: '2' },
    { name: 'InSv', value: '4+' },
    { name: 'Base', value: '32mm' },
  ],
})
const veteranLine = 'Deathwatch Veteran:6"/5/3+/2/6+/2/32mm'
const shield = ['Storm shield']

it('leaves out a line VS Data’s sheet adds for a model bearing the save its selected wargear brings', () => {
  expect([...bearerSaveLines([veteran('5')], [veteranLine], shield)]).toEqual(['Deathwatch Veteran (Storm Shield):6"/5/3+/2/6+/2/4+/32mm'])
})

it('keeps a bearer’s line whose other characteristics differ from the catalogue’s line for the model', () => {
  expect(bearerSaveLines([veteran('6')], [veteranLine], shield).size).toBe(0)
})

it('keeps a bearer’s line named for wargear the VS build did not select', () => {
  expect(bearerSaveLines([veteran('5')], [veteranLine], ['Combat shield']).size).toBe(0)
})
