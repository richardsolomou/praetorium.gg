import { describe, expect, it } from 'vitest'
import { rulesNamed, rulesReferencedIn } from '../shared/catalogueRules'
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
    names: { 'host.oath': 'Oath of the Host', 'host.rite.vow': 'Vow', 'host.pact.vow': 'Vow' },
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

  it('names a catalogue rule VS Data keeps a keyword of by its catalogue name, words or none', () => {
    const rules = new Map([
      ['scouts', { id: 'scouts', name: 'Scouts 6"' }],
      ['quarters', { id: 'quarters', name: 'Close-quarters' }],
      ['other', { id: 'other', name: 'Unrecorded' }],
    ])
    expect(rulesNamed({ index: { rules }, keywords: ['Scouts', 'CLOSE-QUARTERS'] }, ['Scouts 6"', 'CLOSE-QUARTERS', 'Unrecorded'])).toEqual(
      [
        { name: 'Scouts 6"', description: '' },
        { name: 'Close-quarters', description: '' },
      ],
    )
  })

  it('finds a valued weapon keyword by the VS Data keyword it is where no name matches', () => {
    expect(rulesNamed({ index: { rules: new Map() }, keywords: ['Anti-'] }, ['Anti-FLY 3+'])).toEqual([{ name: 'Anti', description: '' }])
  })

  it('names the rules an ability’s VS Data record references where its words are not read', () => {
    expect(
      rulesReferencedIn({ index: { rules: new Map() }, keywords: ['Lethal Hits'] }, [null], [{ references: ['Lethal Hits'] }, undefined]),
    ).toEqual([{ name: 'Lethal Hits', description: '' }])
  })

  it('names a VS Data army rule record by its id, and keeps a catalogue rule’s words beside the record of its name', () => {
    const rule = { id: 'rule', name: 'Oath of the Host', description: 'Catalogue definition.' }
    expect(rulesNamed({ index: { rules: new Map() }, keywords: [], vsRoster }, ['Oath of the Host'])).toEqual([
      { name: 'Oath of the Host', description: '', vsDataId: 'host.oath' },
    ])
    expect(rulesNamed({ index: { rules: new Map([[rule.id, rule]]) }, keywords: [], vsRoster }, ['Oath of the Host'])).toEqual([
      { name: 'Oath of the Host', description: 'Catalogue definition.', vsDataId: 'host.oath' },
    ])
  })

  it('names no rule for a name only two Detachments’ rules share, and no record beside a catalogue rule of that name', () => {
    const rule = { id: 'rule', name: 'Vow', description: 'Catalogue definition.' }
    expect(rulesNamed({ index: { rules: new Map() }, keywords: [], vsRoster }, ['Vow'])).toEqual([])
    expect(rulesNamed({ index: { rules: new Map([[rule.id, rule]]) }, keywords: [], vsRoster }, ['Vow'])).toEqual([
      { name: 'Vow', description: 'Catalogue definition.' },
    ])
  })
})
