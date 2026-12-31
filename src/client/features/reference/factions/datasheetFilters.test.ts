import { expect, it } from 'vitest'
import type { FactionDatasheet } from '../../../../contracts/catalogue'
import { datasheetChoiceCounts, filterDatasheets, keywordOptions } from './datasheetFilters'

const sheet = (id: string, keywords: string[], nonMatchedPlay?: FactionDatasheet['nonMatchedPlay']) =>
  ({ id, keywords, ...(nonMatchedPlay ? { nonMatchedPlay } : {}) }) as FactionDatasheet

const units = [
  sheet('warriors', ['Faction: Necrons', 'Infantry', 'Battleline', 'Necron Warriors']),
  sheet('immortals', ['Faction: Necrons', 'Infantry', 'Battleline', 'Immortals']),
  sheet('overlord', ['Faction: Necrons', 'Infantry', 'Character', 'Overlord']),
  sheet('stalker', ['Faction: Necrons', 'Vehicle', 'Walker', 'Tomb Stalker'], 'legends'),
]

it('offers only keywords that narrow the list without naming a single datasheet', () => {
  expect(keywordOptions(units)).toEqual([
    { keyword: 'Battleline', label: 'BATTLELINE', count: 2 },
    { keyword: 'Infantry', label: 'INFANTRY', count: 3 },
  ])
})

it('keeps datasheets that carry every chosen keyword from a shown source', () => {
  const shown = filterDatasheets(units, { hidden: new Set(['legends']), keywords: new Set(['Infantry', 'Battleline']), only: [] })
  expect(shown.map((unit) => unit.id)).toEqual(['warriors', 'immortals'])
})

it('counts what each choice would leave beside the search and the other filters', () => {
  const counts = datasheetChoiceCounts(
    units,
    { hidden: new Set(['legends']), keywords: new Set(['Infantry']), only: [] },
    { owned: new Set(['warriors', 'stalker']), favourite: new Set(['stalker']) },
  )
  expect({
    sources: counts.sources,
    keywords: Object.fromEntries(['Battleline', 'Character', 'Vehicle'].map((keyword) => [keyword, counts.keywords.get(keyword) ?? 0])),
    account: counts.account,
  }).toEqual({
    sources: { matched: 3, legends: 0, crucible: 0 },
    keywords: { Battleline: 2, Character: 1, Vehicle: 0 },
    account: { owned: 1, favourite: 0 },
  })
})
