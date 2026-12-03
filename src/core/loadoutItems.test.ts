import { expect, it } from 'vitest'
import { holdsLoadout, loadoutItemsIn } from './loadoutItems'

it('reads every item a printed loadout lists, split on semicolons and commas, without counts or articles', () => {
  expect(
    loadoutItemsIn(
      '**The Sergeant is equipped with:** 1 The Executioner’s Axe; bolt pistol.\nThis model is equipped with: 1 Armoured Tracks, 2 Storm Bolters',
    ),
  ).toEqual([{ item: 'executionersaxe' }, { item: 'boltpistol' }, { item: 'armouredtracks' }, { item: 'stormbolters', many: true }])
})

it('reads a list broken across lines to its full stop', () => {
  expect(loadoutItemsIn('Every model is equipped with: rifle;\nplasma gun.')).toEqual([{ item: 'rifle' }, { item: 'plasmagun' }])
})

it('reads only an explicit nothing as no items, and a list with no items, or no list, as unreadable', () => {
  expect([
    loadoutItemsIn('**This model is equipped with:** nothing.'),
    loadoutItemsIn('**This model is equipped with:**'),
    loadoutItemsIn('See the datasheet.'),
  ]).toEqual([[], null, null])
})

it('holds a counted plural by its singular, but never merges two labels a final s alone tells apart', () => {
  expect([
    holdsLoadout([{ item: 'heavybolters', many: true }], ['Heavy bolter']),
    holdsLoadout([{ item: 'atlas' }], ['Atla']),
    holdsLoadout([{ item: 'heavybolters', many: true }, { item: 'heavybolter' }], ['Heavy bolter']),
  ]).toEqual([true, false, false])
})
