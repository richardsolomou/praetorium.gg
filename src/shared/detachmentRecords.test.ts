import { expect, it } from 'vitest'
import type { Stratagem } from '../core/battle'
import type { VsDataConstruction } from '../core/vsDataConstruction'
import type { LoadedRules } from './rules'
import { vsArmyRules, vsDetachmentPlayedStratagems, vsDetachmentRecord } from './detachmentRecords'

const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const construction: VsDataConstruction = {
  release: 'test',
  rulesVersion: { edition: '11th', update: 'test' },
  unavailable: [],
  points: [],
  definitions: {
    faction: {
      'space-marines': record('Space Marines', { armyRules: ['space-marines.oath-of-moment'] }),
      'space-wolves': record('Space Wolves', { parent: 'space-marines', armyRules: ['space-wolves.curse-of-the-wulfen'] }),
      'blood-angels': record('Blood Angels', { parent: 'space-marines' }),
      aeldari: record('Aeldari', { armyRules: ['aeldari.battle-focus'] }),
      'aeldari-2': record('Aeldari', {}),
      'imperial-knights': record('Imperial Knights', { armyRules: ['imperial-knights.code-chivalric'] }),
    },
    detachment: {
      'space-marines.gladius': record('Gladius Task Force', {
        faction: 'space-marines',
        rules: ['space-marines.gladius.combat-doctrines'],
        enhancements: ['space-marines.gladius.artificer-armour'],
        stratagems: ['space-marines.gladius.armour-of-contempt', 'space-marines.gladius.unlisted'],
      }),
    },
    enhancement: { 'space-marines.gladius.artificer-armour': record('Artificer Armour', { detachment: 'space-marines.gladius' }) },
  },
}
const names: Record<string, string> = {
  'space-marines.oath-of-moment': 'Oath of Moment',
  'space-wolves.curse-of-the-wulfen': 'Curse of the Wulfen',
  'aeldari.battle-focus': 'Battle Focus',
  'imperial-knights.code-chivalric': 'Code Chivalric',
  'shared.super-heavy-walker': 'Super-heavy Walker',
  'space-marines.gladius.combat-doctrines': 'Combat Doctrines',
  'space-marines.gladius.unlisted': 'Unlisted',
}
const loaded = {
  vsRoster: {
    construction,
    books: { sm: 'space-marines', sw: 'space-wolves', ba: 'blood-angels', ae2: 'aeldari-2', ik: 'imperial-knights' },
    detachments: { gladius: 'space-marines.gladius' },
    abilities: { records: { byId: {}, bySheet: {} }, names },
  },
} as never
const typed: Stratagem = {
  key: 'space-marines.gladius.armour-of-contempt',
  name: 'Armour of Contempt',
  cp: 1,
  limit: 'phase',
  phases: ['shooting'],
  turn: 'opponent-turn',
}
const rules = { byDetachment: new Map([['space-marines', new Map([['Gladius Task Force', [typed]]])]]) } as unknown as Pick<
  LoadedRules,
  'byDetachment'
>
const named = (refs: { name: string }[]) => refs.map((ref) => ref.name)

it("reads a Detachment's rules, Enhancements and Stratagems from its VS Data record, typing each Stratagem the rules know", () => {
  expect(vsDetachmentRecord(loaded, rules, 'gladius')).toEqual({
    optionId: 'gladius',
    vsDataId: 'space-marines.gladius',
    name: 'Gladius Task Force',
    rules: [{ id: 'space-marines.gladius.combat-doctrines', name: 'Combat Doctrines' }],
    enhancements: [{ id: 'space-marines.gladius.artificer-armour', name: 'Artificer Armour' }],
    stratagems: [
      { id: 'space-marines.gladius.armour-of-contempt', name: 'Armour of Contempt', cp: 1, phases: ['shooting'], turn: 'opponent-turn' },
      { id: 'space-marines.gladius.unlisted', name: 'Unlisted' },
    ],
  })
})

// A card Game Datacards files under no Detachment, and writes no card for, still plays as the VS Data release types it,
// and carries its VS Data ID as its written card, which its published summary is read and frozen by.
it('plays a record-listed Stratagem no Detachment pool files, with every play field the release types', () => {
  const unfiled: Stratagem = {
    key: 'space-marines.gladius.unlisted',
    name: 'Unlisted',
    cp: 2,
    limit: 'battle',
    phases: ['movement'],
    turn: 'opponent-turn',
    windows: [{ phase: 'movement', turn: 'opponent-turn' }],
  }
  expect(
    vsDetachmentPlayedStratagems(
      loaded,
      { ...rules, detachmentDetails: new Map(), unfiledStratagems: new Map([[unfiled.key, unfiled]]) },
      'gladius',
    ),
  ).toEqual({
    stratagems: [typed, unfiled],
    written: [
      { id: typed.key, type: null, description: null },
      { id: unfiled.key, type: null, description: null },
    ],
  })
})

it('reads no Detachment for an option VS Data has no record of', () => expect(vsDetachmentRecord(loaded, rules, 'unknown')).toBeNull())

it.each([
  ['its own and its parent faction’s', 'sw', ['Curse of the Wulfen', 'Oath of Moment']],
  ['its parent faction’s where it lists none', 'ba', ['Oath of Moment']],
  ['Aeldari’s for the Legends units VS Data split off', 'ae2', ['Battle Focus']],
  ['the shared rule of the Knight and Titan factions', 'ik', ['Code Chivalric', 'Super-heavy Walker']],
])("reads a book's army rules: %s", (_case, book, expected) => expect(named(vsArmyRules(loaded, book))).toEqual(expected))
