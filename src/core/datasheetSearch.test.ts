import { describe, expect, it } from 'vitest'
import {
  dedupeWeapons,
  matchDatasheet as matchWords,
  queryWords,
  searchDatasheetEntries,
  type DatasheetSearchFields,
} from './datasheetSearch'

it('looks for no more than a search field takes, though folding can lengthen what was typed', () => {
  // The ligature folds to three letters.
  expect(queryWords('ﬃ'.repeat(120)).join(' ')).toHaveLength(160)
  expect(queryWords(Array.from({ length: 60 }, (_, at) => `${at}`).join(' '))).toHaveLength(40)
})

const matchDatasheet = (query: string, fields: DatasheetSearchFields) => matchWords(queryWords(query), fields)

const fields = {
  name: 'Technomancer',
  keywords: ['Character', 'Cryptek'],
  abilities: ['Rites of Reanimation'],
  weapons: ['Staff of light'],
  weaponKeywords: ['Assault', 'Lethal Hits'],
  wargear: ['Canoptek cloak'],
}

const withAbility = (name: string, description: string, over: Partial<DatasheetSearchFields> = {}): DatasheetSearchFields => ({
  ...fields,
  abilityDescriptions: [{ name, description }],
  ...over,
})
const empty: DatasheetSearchFields = { name: 'Overlord', keywords: [], abilities: [], weapons: [], weaponKeywords: [], wargear: [] }

describe('datasheet search', () => {
  it.each([
    ['advance and charge', 'This unit can declare a charge even if it Advanced this turn.'],
    ['fight on death', 'Each time a model is destroyed, it can fight before it is removed.'],
  ])('finds common effect phrasing in publisher wording: %s', (query, description) => {
    expect(matchDatasheet(query, withAbility('Special ability', description))?.reasons).toEqual([
      { kind: 'ability', value: 'Special ability' },
    ])
  })

  it('ranks a complete ability-effect match ahead of words spread across fields', () => {
    const complete = matchDatasheet('gain 1cp', withAbility('Strategist', 'You gain 1CP.'))
    const scattered = matchDatasheet('gain 1cp', { ...fields, abilities: ['Gain'], weapons: ['1 CP'] })
    expect(complete!.score).toBeLessThan(scattered!.score)
  })

  it('does not match regaining wounds as gaining CP', () => {
    expect(matchDatasheet('gain 1cp', withAbility('Repair', 'Regain 1 wound by spending CP.'))).toBeNull()
  })
  it.each(['gain 1cp', 'gain 1 CP', 'gain 1 command point', 'gain 1cp command phase'])(
    'finds command-point abilities by their effect: %s',
    (query) => {
      expect(matchDatasheet(query, withAbility('Grand Strategist', 'At the start of your Command phase, you gain 1 CP.'))?.reasons).toEqual(
        [{ kind: 'ability', value: 'Grand Strategist' }],
      )
    },
  )

  it.each([2, 12])('does not confuse gaining %i command points with gaining one', (amount) => {
    expect(matchDatasheet('gain 1cp', withAbility('Grand Strategist', `In your Command phase, you gain ${amount}CP.`))).toBeNull()
  })
  it('filters loaded picker entries with the same ranking and match reasons', () => {
    const entries = [
      { id: 'technomancer', name: 'Technomancer', search: fields },
      { id: 'conclave', name: 'Cryptek Conclave', search: { ...fields, name: 'Cryptek Conclave', keywords: [] } },
      { id: 'missing', name: 'Unknown', search: null },
    ]
    expect(
      searchDatasheetEntries(entries, 'cryptek', (entry) => entry.search).map(({ id, matchReasons }) => ({ id, matchReasons })),
    ).toEqual([
      { id: 'conclave', matchReasons: undefined },
      { id: 'technomancer', matchReasons: [{ kind: 'keyword', value: 'Cryptek' }] },
    ])
  })

  it('leaves out ability-effect matches while a datasheet matches by its own fields', () => {
    const entries = [
      { name: 'Intercessor Squad', search: { ...fields, name: 'Intercessor Squad' } },
      {
        name: 'Lieutenant',
        search: withAbility('Leader', 'This model can lead an Intercessor Squad.', { name: 'Lieutenant' }),
      },
    ]
    expect(searchDatasheetEntries(entries, 'intercessor squad', (entry) => entry.search).map(({ name }) => name)).toEqual([
      'Intercessor Squad',
    ])
  })

  it('offers ability-effect matches when nothing matches by its own fields', () => {
    const entries = [
      {
        name: 'Imotekh',
        search: withAbility('Grand Strategist', 'You gain 1CP.', { name: 'Imotekh' }),
      },
    ]
    expect(searchDatasheetEntries(entries, 'gain 1cp', (entry) => entry.search).map(({ name }) => name)).toEqual(['Imotekh'])
  })

  it('offers close name matches when nothing matches directly', () => {
    const entries = [
      { name: 'Chaplain in Terminator Armour', search: { ...fields, name: 'Chaplain in Terminator Armour' } },
      { name: 'Captain in Terminator Armour', search: { ...fields, name: 'Captain in Terminator Armour' } },
    ]
    expect(searchDatasheetEntries(entries, 'terminator chaplin', (entry) => entry.search)).toEqual([
      expect.objectContaining({ name: 'Chaplain in Terminator Armour', fuzzy: true }),
    ])
  })

  it('keeps close name matches out while anything matches directly', () => {
    const entries = [
      { name: 'Chaplain', search: { ...fields, name: 'Chaplain' } },
      { name: 'Chapter Master', search: { ...fields, name: 'Chapter Master' } },
    ]
    expect(searchDatasheetEntries(entries, 'chaplain', (entry) => entry.search)).toEqual([entries[0]])
  })

  it('matches words across structured fields', () => {
    expect(matchDatasheet('cryptek staff', fields)?.reasons).toEqual([
      { kind: 'keyword', value: 'Cryptek' },
      { kind: 'weapon', value: 'Staff of light' },
    ])
  })

  it('normalizes punctuation and partial words', () => {
    expect(matchDatasheet('rites-reanim', fields)?.reasons).toEqual([{ kind: 'ability', value: 'Rites of Reanimation' }])
  })

  it('returns no more than three reasons', () => {
    expect(
      matchDatasheet('one two three four', {
        ...empty,
        keywords: ['One'],
        abilities: ['Two'],
        weapons: ['Three'],
        weaponKeywords: ['Four'],
      })?.reasons,
    ).toEqual([
      { kind: 'keyword', value: 'One' },
      { kind: 'ability', value: 'Two' },
      { kind: 'weapon', value: 'Three' },
    ])
  })

  it('returns the smallest set of reasons that explains the query', () => {
    expect(
      matchDatasheet('destroyer cult', {
        ...empty,
        name: 'Hexmark',
        keywords: ['Destroyer Cult', 'Hexmark Destroyer'],
      })?.reasons,
    ).toEqual([{ kind: 'keyword', value: 'Destroyer Cult' }])
  })

  it('finds the smallest explanation when a greedy choice would use three reasons', () => {
    expect(
      matchDatasheet('alpha beta gamma delta epsilon zeta', {
        ...empty,
        keywords: ['Alpha beta gamma delta'],
        abilities: ['Alpha beta epsilon'],
        weapons: ['Gamma delta zeta'],
      })?.reasons,
    ).toEqual([
      { kind: 'ability', value: 'Alpha beta epsilon' },
      { kind: 'weapon', value: 'Gamma delta zeta' },
    ])
  })

  it('bounds explanation search for queries with many words', () => {
    expect(
      matchDatasheet('alpha beta gamma delta epsilon zeta eta theta iota', {
        ...empty,
        keywords: ['Alpha beta gamma delta eta'],
        abilities: ['Alpha beta epsilon zeta eta'],
        weapons: ['Gamma delta theta iota'],
      })?.reasons,
    ).toEqual([
      { kind: 'keyword', value: 'Alpha beta gamma delta eta' },
      { kind: 'ability', value: 'Alpha beta epsilon zeta eta' },
      { kind: 'weapon', value: 'Gamma delta theta iota' },
    ])
  })

  it('bounds explanation search when many fields match', () => {
    expect(
      matchDatasheet('alpha beta gamma delta epsilon zeta', {
        ...empty,
        keywords: ['Alpha beta gamma delta'],
        abilities: ['Alpha beta epsilon'],
        weapons: ['Gamma delta zeta'],
        weaponKeywords: [
          'Alpha gamma',
          'Alpha delta',
          'Alpha epsilon',
          'Alpha zeta',
          'Beta gamma',
          'Beta delta',
          'Beta epsilon',
          'Beta zeta',
        ],
        wargear: ['Gamma epsilon', 'Gamma zeta', 'Delta epsilon', 'Delta zeta', 'Alpha', 'Beta'],
      })?.reasons,
    ).toEqual([
      { kind: 'keyword', value: 'Alpha beta gamma delta' },
      { kind: 'ability', value: 'Alpha beta epsilon' },
      { kind: 'weapon', value: 'Gamma delta zeta' },
    ])
  })

  it('collapses firing modes and casing variants to the first printed weapon name', () => {
    expect(dedupeWeapons(['➤ Plasma pistol - Standard', '➤ Plasma pistol - Supercharge', 'Power Fist', 'Power fist'])).toEqual([
      '➤ Plasma pistol - Standard',
      'Power Fist',
    ])
  })

  it('does not match unrelated words', () => {
    expect(matchDatasheet('tesla', fields)).toBeNull()
  })

  it('ranks names ahead of metadata', () => {
    const name = matchDatasheet('technomancer', fields)
    const keyword = matchDatasheet('cryptek', fields)

    expect(name?.score).toBeLessThan(keyword?.score ?? Infinity)
    expect(name?.reasons).toEqual([])
  })
})
