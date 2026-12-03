import { expect, it } from 'vitest'
import { loadoutItemKey, loadoutItemsIn } from './loadoutItems'

it('reads every item a printed loadout lists, split on semicolons and commas, without counts or articles', () => {
  expect(
    loadoutItemsIn(
      '**The Sergeant is equipped with:** 1 The Executioner’s Axe; bolt pistol.\nThis model is equipped with: 1 Armoured Tracks, 1 Storm Bolter',
    ),
  ).toEqual(['executionersaxe', 'boltpistol', 'armouredtrack', 'stormbolter'])
})

it('reads a loadout of nothing as no items, and one with no list as unreadable', () => {
  expect([loadoutItemsIn('**This model is equipped with:** nothing.'), loadoutItemsIn('See the datasheet.')]).toEqual([[], null])
})

it('keys a card’s plural and VS Data’s singular spelling of an item alike', () => {
  expect(loadoutItemKey('2 Anvillus defence batteries')).toBe(loadoutItemKey('Anvillus Defence Battery'))
})
