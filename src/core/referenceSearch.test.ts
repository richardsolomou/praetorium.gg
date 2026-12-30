import { expect, it } from 'vitest'
import {
  abilityFieldsIn,
  OWN_SEARCH_BATTLES,
  ownSearchLists,
  prepareReferenceSearch,
  searchAll,
  searchReference,
  type GlobalSearchIndex,
} from './referenceSearch'
import { rosterLabel } from './rosterLabel'

const datasheet = (name: string) => ({
  targetId: name,
  allied: false,
  name,
  fields: { name, keywords: ['Infantry'], abilities: [], weapons: [], weaponKeywords: [], wargear: [] },
  result: {
    id: `datasheet:${name}`,
    group: 'Datasheets' as const,
    label: name,
    detail: 'Necrons',
    href: `/factions/necrons/datasheets/${name}`,
  },
})
const index = (count: number): GlobalSearchIndex => ({
  factions: [],
  detachments: [],
  datasheets: Array.from({ length: count }, (_, at) => datasheet(`Warrior ${at}`)),
  missions: [],
  rules: [],
})

it('prepares a large index in idle-sized slices', () => {
  expect([...prepareReferenceSearch(index(450))]).toHaveLength(2)
})

it('finds the same results after preparing the index', () => {
  const prepared = index(3)
  const before = searchReference('warrior 2', index(3))
  for (const _ of prepareReferenceSearch(prepared));
  expect(searchReference('warrior 2', prepared)).toEqual(before)
})

const battle = (token: string) => ({ token, status: 'active', players: ['Alice'], armies: [null], mission: null })

it('offers a player’s most recent battles to search, up to the limit the service searches', () => {
  const battles = Array.from({ length: OWN_SEARCH_BATTLES + 5 }, (_, at) => battle(`b${at}`))
  expect(ownSearchLists([], battles, []).battles.map((entry) => entry.token)).toEqual(
    battles.slice(0, OWN_SEARCH_BATTLES).map((entry) => entry.token),
  )
})

it('offers a battle loaded on two pages once', () => {
  expect(ownSearchLists([], [battle('a'), battle('a'), battle('b')], []).battles.map((entry) => entry.token)).toEqual(['a', 'b'])
})

it('labels a roster with its faction, detachments and points', () => {
  const factions = [{ id: 'necrons', displayName: 'Necrons', detachments: [{ id: 'awakened', name: 'Awakened Dynasty' }] }]
  const roster = { id: 'army', name: 'Army', limit: 2000, catalogueId: 'necrons', detachmentIds: ['awakened'] }
  expect(ownSearchLists([roster], [], factions).rosters[0]?.label).toBe(
    rosterLabel({ factionName: 'Necrons', detachmentNames: ['Awakened Dynasty'], limit: 2000 }),
  )
})

const rule = (title: string, summary?: string) => ({
  search: title.toLowerCase(),
  summary,
  result: { id: `rule:${title}`, group: 'Rules' as const, label: title, detail: 'Core Rules', href: `/rules#${title}` },
})

it('leads with the rules named for the query ahead of a datasheet whose name only contains it', () => {
  const searched = { ...index(0), datasheets: [datasheet('Recovery Vehicle')], rules: [rule('Taking Cover'), rule('Cover')] }
  expect(searchAll('cover', searched, null).map((result) => result.label)).toEqual(['Cover', 'Taking Cover', 'Recovery Vehicle'])
})

it('finds a rule by a keyword its summary names, after the rules named for it', () => {
  const searched = {
    ...index(0),
    rules: [
      rule('Plunging Fire', 'Improve BS by 1 when the attacker is TOWERING.'),
      rule('Cover', 'Uncovered units are not towering.'),
      rule('Towering'),
    ],
  }
  expect(searchAll('towering', searched, null).map((result) => result.label)).toEqual(['Towering', 'Plunging Fire', 'Cover'])
  // With nothing named for it, the rules that explain a keyword lead the many datasheets that carry it.
  const keyworded = { ...datasheet('Knight Paladin'), fields: { ...datasheet('Knight Paladin').fields, keywords: ['Towering'] } }
  const mentioned = { ...searched, datasheets: [keyworded], rules: [rule('Plunging Fire', 'The attacker is TOWERING.')] }
  expect(searchAll('towering', mentioned, null).map((result) => result.label)).toEqual(['Plunging Fire', 'Knight Paladin'])
})

it('finds a detachment by its name, a card’s name and what a card does, and a datasheet by a misspelt name', () => {
  const detachment = {
    search: 'awakened dynasty',
    cards: [
      { kind: 'stratagem' as const, name: 'Hungry Void', description: null },
      { kind: 'stratagem' as const, name: 'Conquering Tyrant', description: 'Melee weapons get +1 Strength.' },
    ],
    result: { id: 'awakened', group: 'Detachments' as const, label: 'Awakened Dynasty', detail: 'Necrons', href: '/awakened' },
  }
  const searched = { ...index(0), detachments: [detachment], datasheets: [datasheet('Immortals')] }
  const found = ['dynasty', 'hungry void', 'melee strength', 'imortals'].map((typed) => searchReference(typed, searched)[0]?.label)
  expect(found).toEqual(['Awakened Dynasty', 'Awakened Dynasty', 'Awakened Dynasty', 'Immortals'])
})

it('gives a book’s own search what its abilities do, less the army rule most of it carries', () => {
  const entry = (name: string, abilities: string[], abilityDescriptions?: { name: string; description: string }[]) => {
    const base = datasheet(name)
    return { ...base, fields: { ...base.fields, abilities, abilityDescriptions }, result: { ...base.result, id: `datasheet:nids:${name}` } }
  }
  const stance = [{ name: 'Defensive Stance', description: 'Improve Objective Control.' }]
  const searched = {
    ...index(1),
    datasheets: [entry('Guard', ['Synapse', 'Defensive Stance'], stance), entry('Lictor', ['Synapse']), entry('Tyrant', ['Synapse'])],
  }
  expect(abilityFieldsIn(searched, 'nids')).toEqual({
    Guard: { abilities: ['Defensive Stance'], abilityDescriptions: stance },
    Lictor: { abilities: [] },
    Tyrant: { abilities: [] },
  })
})
