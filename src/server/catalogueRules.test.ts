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
    expect(rulesNamed({ index: { rules: new Map() }, keywords: ['Linked Fire'] }, ['Linked Fire'])).toEqual([
      { name: 'Linked Fire', description: '' },
    ])
  })

  it('answers a parameterized keyword by its name', () => {
    expect(rulesNamed({ index: { rules: new Map() }, keywords: ['Sustained Hits'] }, ['Sustained Hits D3'])).toEqual([
      { name: 'Sustained Hits', description: '' },
    ])
  })

  it('keeps the catalogue definition when VS Data names the same keyword', () => {
    const rule = { id: 'rule', name: 'Stealth', description: 'Catalogue definition.' }
    expect(rulesNamed({ index: { rules: new Map([[rule.id, rule]]) }, keywords: ['Stealth'] }, ['Stealth'])).toEqual([
      { name: 'Stealth', description: 'Catalogue definition.' },
    ])
  })

  it('names a catalogue rule VS Data keeps a keyword of by its catalogue name, words or none, beside the plain keyword', () => {
    const rules = new Map([
      ['scouts', { id: 'scouts', name: 'Scouts 6"' }],
      ['quarters', { id: 'quarters', name: 'Close-quarters' }],
      ['other', { id: 'other', name: 'Unrecorded' }],
    ])
    const loaded = { index: { rules }, keywords: ['Scouts', 'CLOSE-QUARTERS'] }
    expect(rulesNamed(loaded, ['Scouts 6"', 'CLOSE-QUARTERS', 'Unrecorded'])).toEqual([
      { name: 'Scouts 6"', description: '' },
      { name: 'Close-quarters', description: '' },
      { name: 'Scouts', description: '' },
    ])
    // Another value names the plain keyword, never the 6" rule.
    expect(rulesNamed(loaded, ['Scouts 9"'])).toEqual([{ name: 'Scouts', description: '' }])
  })

  it('finds a keyword no name matches by its plain rule, never a valued one the catalogue holds alone', () => {
    const rules = new Map([['fnp', { id: 'fnp', name: 'Feel No Pain 5+', description: 'Ignore a wound on a 5+.' }]])
    expect(rulesNamed({ index: { rules }, keywords: ['Feel No Pain', 'Anti-'] }, ['Feel No Pain X+', 'Anti-FLY 3+'])).toEqual([
      { name: 'Feel No Pain', description: '' },
      { name: 'Anti', description: '' },
    ])
  })

  it('names a VS Data army rule record by its id, its apostrophes curly or not, and keeps a catalogue rule’s words beside it', () => {
    const rule = { id: 'rule', name: "Oath of the Host's Gift", description: 'Catalogue definition.' }
    expect(rulesNamed({ index: { rules: new Map() }, keywords: [], vsRoster }, ["Oath of the Host's Gift"])).toEqual([
      { name: 'Oath of the Host’s Gift', description: '', vsDataId: 'host.oath' },
    ])
    expect(rulesNamed({ index: { rules: new Map([[rule.id, rule]]) }, keywords: [], vsRoster }, ['Oath of the Host’s Gift'])).toEqual([
      { name: "Oath of the Host's Gift", description: 'Catalogue definition.', vsDataId: 'host.oath' },
    ])
  })

  it('names no rule for a name only two Detachments’ rules share, and no record beside a catalogue rule of that name', () => {
    const rule = { id: 'rule', name: 'Vow', description: 'Catalogue definition.' }
    expect(rulesNamed({ index: { rules: new Map() }, keywords: [], vsRoster }, ['Vow'])).toEqual([])
    expect(rulesNamed({ index: { rules: new Map([[rule.id, rule]]) }, keywords: [], vsRoster }, ['Vow'])).toEqual([
      { name: 'Vow', description: 'Catalogue definition.' },
    ])
  })

  it('names a catalogue rule with no words that a VS Data record names, as gear naming the core rule Keywords', () => {
    const rules = new Map([
      ['keywords', { id: 'keywords', name: 'Keywords' }],
      ['other', { id: 'other', name: 'Unrecorded' }],
    ])
    const loaded = {
      index: { rules },
      keywords: [],
      vsRoster: { ...vsRoster, facts: { 'ability:host.gear': { references: ['Keywords'] } } },
    }
    expect(rulesNamed(loaded, ['Keywords', 'Unrecorded'])).toEqual([{ name: 'Keywords', description: '' }])
  })

  it('reads a starred or bracketed name as the keyword it qualifies, and a row with no words as its plain keyword only', () => {
    const rules = new Map([['fnp', { id: 'fnp', name: 'Feel No Pain 5+', description: 'Ignore a wound on a 5+.' }]])
    const loaded = { index: { rules }, keywords: ['Feel No Pain', 'Conversion', 'Damaged'] }
    expect(rulesNamed(loaded, ['Conversion (Thunderkyn)'])).toEqual([{ name: 'Conversion', description: '' }])
    expect(keywordRulesNamed(loaded, ['Feel No Pain 5+*', 'Damaged: 1-6 Wounds Remaining', 'Unrecorded'])).toEqual([
      { name: 'Feel No Pain', description: '' },
      { name: 'Damaged', description: '' },
    ])
  })
})
