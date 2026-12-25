import { describe, expect, it } from 'vitest'
import { keywordRulesNamed, rulesNamed } from '../shared/catalogueRules'
import { testVsRoster } from './catalogue.fixtures'

/** A rules version whose VS Data records one army rule and two Detachments' rules, one name held by two records. */
const vsRoster = {
  ...testVsRoster(
    {
      definitions: {
        faction: { host: { name: 'Host', data: { formatVersion: 2, armyRules: ['host.oath'] } } },
        detachment: {
          'host.rite': { name: 'Rite', data: { formatVersion: 2, faction: 'host', rules: ['host.rite.vow'] } },
          'host.pact': { name: 'Pact', data: { formatVersion: 2, faction: 'host', rules: ['host.pact.vow'] } },
        },
      },
    },
    { books: { cat: 'host' } },
  ),
  abilities: {
    records: { byId: {}, bySheet: {} },
    names: { 'host.oath': 'Oath of the Host’s Gift', 'host.rite.vow': 'Vow', 'host.pact.vow': 'Vow' },
  },
}

describe('keyword rule definitions', () => {
  it.each([
    ['a keyword the catalogue omits', ['Linked Fire'], ['Linked Fire'], ['Linked Fire']],
    ['a parameterized keyword', ['Sustained Hits'], ['Sustained Hits D3'], ['Sustained Hits']],
    [
      'a keyword no name matches, by its plain rule',
      ['Feel No Pain', 'Anti-'],
      ['Feel No Pain X+', 'Anti-FLY 3+'],
      ['Feel No Pain', 'Anti'],
    ],
  ])('names VS Data’s ability, with no text, for %s', (_case, keywords, asked, named) => {
    expect(rulesNamed({ keywords }, asked)).toEqual(named.map((name) => ({ name, description: '' })))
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
