import { describe, expect, it } from 'vitest'
import { findUnits } from './rosterFind'

const card = (index: number, name: string, wargear: string[] = [], enhancements: string[] = []) => ({
  index,
  name,
  unit: { entryId: `entry-${index}`, wargear: wargear.map((item) => ({ name: item })), enhancements, upgrades: [] },
})
const cards = [
  card(0, 'Captain', [], ['Artificer Armour']),
  card(1, 'Hellblasters', ['Plasma incinerator']),
  card(2, 'Hellblasters', ['Bolt pistol']),
]
const datasheet = {
  name: 'Hellblasters',
  keywords: ['Infantry'],
  abilities: [],
  weapons: ['Plasma incinerator', 'Bolt pistol'],
  weaponKeywords: ['Hazardous'],
  wargear: ['Plasma incinerator'],
}
const search = (query: string) =>
  findUnits(cards, query, {
    nickname: (index) => (index === 2 ? 'Old Guard' : undefined),
    customAbilities: () => [],
    datasheets: new Map([
      ['entry-1', datasheet],
      ['entry-2', datasheet],
    ]),
    abilities: undefined,
  }).matches
const find = (query: string) => [...search(query).keys()]

describe('finding units in a roster', () => {
  it('finds units by a weapon keyword of their datasheets, as the picker does', () => {
    expect(find('hazardous')).toEqual([1, 2])
  })

  it('finds a unit by the nickname its player gave it', () => {
    expect(find('old guard')).toEqual([2])
  })

  it('finds a unit by its Enhancement', () => {
    expect(find('artificer')).toEqual([0])
  })

  it('names an Enhancement as one, not as an ability', () => {
    expect(search('artificer').get(0)?.reasons).toEqual([{ kind: 'enhancement', value: 'Artificer Armour' }])
  })

  it('finds units by a keyword of their datasheets', () => {
    expect(find('infantry')).toEqual([1, 2])
  })
})
