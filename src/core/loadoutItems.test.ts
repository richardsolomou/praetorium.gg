import { expect, it } from 'vitest'
import { holdsLoadout, loadoutItemsIn } from './loadoutItems'

it('reads every item a printed loadout lists, split on semicolons and commas, without counts or articles', () => {
  expect(
    loadoutItemsIn(
      '**The Sergeant is equipped with:** 1 The Executioner’s Axe; bolt pistol.\nThis model is equipped with: 1 Armoured Tracks, 2 Storm Bolters.',
    ),
  ).toEqual(['executionersaxe', 'boltpistol', 'armouredtracks', 'stormbolters'])
})

it('reads a list broken across lines after a separator to its full stop, or to the card’s end', () => {
  expect([
    loadoutItemsIn('Every model is equipped with: rifle;\nplasma gun.'),
    loadoutItemsIn('Every model is equipped with: rifle; plasma gun'),
  ]).toEqual([
    ['rifle', 'plasmagun'],
    ['rifle', 'plasmagun'],
  ])
})

it('reads only an explicit nothing as no items, and any list that does not read whole to its full stop as unreadable', () => {
  expect([
    loadoutItemsIn('**This model is equipped with:** nothing.'),
    loadoutItemsIn('**This model is equipped with:**'),
    loadoutItemsIn('See the datasheet.'),
    loadoutItemsIn('Every model is equipped with: rifle\n; plasma gun.'),
  ]).toEqual([[], null, null, null])
})

it('holds an item only by its exact label, never a plural by a singular', () => {
  expect([
    holdsLoadout(['boltpistol'], ['Bolt Pistol']),
    holdsLoadout(['heavybolters'], ['Heavy bolter']),
    holdsLoadout(['atlas'], ['Atla']),
  ]).toEqual([true, false, false])
})
