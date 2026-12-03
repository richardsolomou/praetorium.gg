import { expect, it } from 'vitest'
import { holdsLoadout, loadoutItemsIn } from './loadoutItems'

it('reads every item a printed loadout lists, split on semicolons and commas, without counts or articles', () => {
  expect(
    loadoutItemsIn(
      '**The Sergeant is equipped with:** 1 The Executioner’s Axe; bolt pistol.\nThis model is equipped with: 1 Armoured Tracks, 2 Storm Bolters.',
    ),
  ).toEqual([{ item: 'executionersaxe' }, { item: 'boltpistol' }, { item: 'armouredtracks' }, { item: 'stormbolters', count: 2 }])
})

it('reads a list broken across lines after a separator to its full stop, or to the card’s end', () => {
  expect([
    loadoutItemsIn('Every model is equipped with: rifle;\nplasma gun.'),
    loadoutItemsIn('Every model is equipped with: rifle; plasma gun'),
  ]).toEqual([
    [{ item: 'rifle' }, { item: 'plasmagun' }],
    [{ item: 'rifle' }, { item: 'plasmagun' }],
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

it('holds an item by its exact label, and a counted plural only by an item VS Data gives the same count of', () => {
  expect([
    holdsLoadout([{ item: 'boltpistol' }], [['Bolt Pistol', 1]]),
    holdsLoadout([{ item: 'lascannons', count: 2 }], [['Lascannon', 2]]),
    holdsLoadout([{ item: 'heavyflamers', count: 2 }], [['Heavy flamer', 2]]),
    holdsLoadout([{ item: 'heavybolters' }], [['Heavy bolter', 2]]),
    holdsLoadout([{ item: 'lascannons', count: 2 }], [['Lascannon', 1]]),
    holdsLoadout([{ item: 'atlas', count: 2 }], [['Atla', 1]]),
  ]).toEqual([true, true, true, false, false, false])
})
