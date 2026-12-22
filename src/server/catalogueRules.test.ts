import { describe, expect, it } from 'vitest'
import { keywordRulesNamed, rulesNamed } from '../shared/catalogueRules'
import { vsRosterData } from '../shared/vsDataLegality'

/** A rules version whose VS Data records one army rule and two Detachments' rules, one name held by two records. */
const vsRoster = {
  ...vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: { name: 'Host', data: { formatVersion: 2, armyRules: ['host.oath'] } } },
        detachment: {
          'host.rite': { name: 'Rite', data: { formatVersion: 2, faction: 'host', rules: ['host.rite.vow'] } },
          'host.pact': { name: 'Pact', data: { formatVersion: 2, faction: 'host', rules: ['host.pact.vow'] } },
        },
      },
    },
    { books: { cat: 'host' }, detachments: {}, units: {}, enhancements: {} },
    null,
    () => undefined,
  ),
  abilities: {
    records: { byId: {}, bySheet: {} },
    names: { 'host.oath': 'Oath of the Host’s Gift', 'host.rite.vow': 'Vow', 'host.pact.vow': 'Vow' },
  },
}

describe('keyword rule definitions', () => {
  it('names VS Data’s ability, with no text, for a keyword the catalogue omits', () => {
    expect(rulesNamed({ keywords: ['Linked Fire'] }, ['Linked Fire'])).toEqual([{ name: 'Linked Fire', description: '' }])
  })

  it('answers a parameterized keyword by its name', () => {
    expect(rulesNamed({ keywords: ['Sustained Hits'] }, ['Sustained Hits D3'])).toEqual([{ name: 'Sustained Hits', description: '' }])
  })

  it('finds a keyword no name matches by its plain rule', () => {
    expect(rulesNamed({ keywords: ['Feel No Pain', 'Anti-'] }, ['Feel No Pain X+', 'Anti-FLY 3+'])).toEqual([
      { name: 'Feel No Pain', description: '' },
      { name: 'Anti', description: '' },
    ])
  })

  it('names a VS Data army rule record by its id, its apostrophes curly or not', () => {
    expect(rulesNamed({ keywords: [], vsRoster }, ["Oath of the Host's Gift"])).toEqual([
      { name: 'Oath of the Host’s Gift', description: '', vsDataId: 'host.oath' },
    ])
  })

  it('names no rule for a name only two Detachments’ rules share', () => {
    expect(rulesNamed({ keywords: [], vsRoster }, ['Vow'])).toEqual([])
  })

  it('reads a starred or bracketed name as the keyword it qualifies, and a row with no words as its plain keyword only', () => {
    const loaded = { keywords: ['Feel No Pain', 'Conversion', 'Damaged'] }
    expect(rulesNamed(loaded, ['Conversion (Thunderkyn)'])).toEqual([{ name: 'Conversion', description: '' }])
    expect(keywordRulesNamed(loaded, ['Feel No Pain 5+*', 'Damaged: 1-6 Wounds Remaining', 'Unrecorded'])).toEqual([
      { name: 'Feel No Pain', description: '' },
      { name: 'Damaged', description: '' },
    ])
  })
})
