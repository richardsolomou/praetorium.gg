import { expect, it } from 'vitest'
import type { LoadedCatalogue } from './catalogueIndex'
import { textFactsOfVsData } from './vsDataEffects'
import { actingArmyRules } from './vsDataOffers'

it('suppresses a represented rule part only while its recorded parent is held', () => {
  const loaded = {
    vsRoster: {
      facts: {
        'ability:example.part': textFactsOfVsData({ partOf: 'example.whole' }),
      },
      abilities: { names: { 'example.whole': 'Shared name', 'example.other': 'Shared name' } },
    },
  } as unknown as LoadedCatalogue
  expect(actingArmyRules(loaded, 'book', ['example.part'], ['example.whole'])).toEqual([])
  expect(actingArmyRules(loaded, 'book', ['example.part'], ['example.other'])).toEqual(['example.part'])
})
