import { expect, it } from 'vitest'
import type { Stratagem } from '../core/battleStratagems'
import type { LoadedRules } from './rules'
import { vsArmyRules, vsDetachmentPlayedStratagems, vsDetachmentRecord, withVsDetachmentRecord } from './detachmentRecords'
import { record, releaseOf } from '../core/vsRecord.fixtures'

const construction = releaseOf({
  faction: {
    'space-marines': record('Space Marines', { armyRules: ['space-marines.oath-of-moment'] }),
    'space-wolves': record('Space Wolves', { parent: 'space-marines', armyRules: ['space-wolves.curse-of-the-wulfen'] }),
    'blood-angels': record('Blood Angels', { parent: 'space-marines' }),
    'imperial-knights': record('Imperial Knights', { armyRules: ['imperial-knights.code-chivalric', 'shared.super-heavy-walker'] }),
    'chaos-knights': record('Chaos Knights', { armyRules: ['shared.super-heavy-walker'] }),
    'titan-legions': record('Titan Legions', { armyRules: ['titan-legions.towering-example'] }),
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
})
const names: Record<string, string> = {
  'space-marines.oath-of-moment': 'Oath of Moment',
  'space-wolves.curse-of-the-wulfen': 'Curse of the Wulfen',
  'imperial-knights.code-chivalric': 'Code Chivalric',
  'shared.super-heavy-walker': 'Super-heavy Walker',
  'titan-legions.towering-example': 'Towering Example',
  'space-marines.gladius.combat-doctrines': 'Combat Doctrines',
  'space-marines.gladius.unlisted': 'Unlisted',
}
const loaded = {
  vsRoster: {
    construction,
    books: {
      sm: 'space-marines',
      sw: 'space-wolves',
      ba: 'blood-angels',
      ik: 'imperial-knights',
      ck: 'chaos-knights',
      titans: 'titan-legions',
    },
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

it('reads the rules an Aeldari Legends record lists for its own book', () => {
  const legends = releaseOf({
    faction: {
      aeldari: record('Aeldari', { armyRules: ['aeldari.battle-focus', 'aeldari.disparate-paths'] }),
      'aeldari-2': record('Aeldari Legends', { armyRules: ['aeldari.battle-focus'] }),
    },
  })
  const catalogue = { vsRoster: { construction: legends, books: { legends: 'aeldari-2' } } } as never
  expect(vsArmyRules(catalogue, 'legends').map((rule) => rule.id)).toEqual(['aeldari.battle-focus'])
})

it("reads a Detachment's rules, Enhancements and Stratagems from its VS Data record, typing each Stratagem the rules know", () => {
  expect(vsDetachmentRecord(loaded, rules, 'gladius')).toEqual({
    optionId: 'gladius',
    vsDataId: 'space-marines.gladius',
    name: 'Gladius Task Force',
    rules: [{ id: 'space-marines.gladius.combat-doctrines', name: 'Combat Doctrines' }],
    enhancements: [{ id: 'space-marines.gladius.artificer-armour', name: 'Artificer Armour' }],
    stratagems: [
      {
        id: 'space-marines.gladius.armour-of-contempt',
        name: 'Armour of Contempt',
        cp: 1,
        phases: ['shooting'],
        turn: 'opponent-turn',
        limit: 'phase',
      },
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
      { id: typed.key, type: null },
      { id: unfiled.key, type: null },
    ],
  })
})

it('reads no Detachment for an option VS Data has no record of', () => expect(vsDetachmentRecord(loaded, rules, 'unknown')).toBeNull())

it.each([
  ['its own and its parent faction’s', 'sw', ['Curse of the Wulfen', 'Oath of Moment']],
  ['its parent faction’s where it lists none', 'ba', ['Oath of Moment']],
  ['the Imperial Knights’ printed rules', 'ik', ['Code Chivalric', 'Super-heavy Walker']],
  ['the Chaos Knights’ printed rules', 'ck', ['Super-heavy Walker']],
  ['the Titan Legions’ printed faction rules', 'titans', ['Towering Example']],
])("reads a book's army rules: %s", (_case, book, expected) => expect(named(vsArmyRules(loaded, book))).toEqual(expected))

// A Detachment reads which rules, Enhancements, Upgrades and Stratagems it has, and their names, from VS Data's record,
// keeping each card's text, points and type where a card prints it, and a card the record does not list.
it('reads a Detachment’s rules, Enhancements and Stratagems from its VS Data record, keeping what its cards print', () => {
  const detail = {
    rules: [
      { name: 'Combat Doctrines', description: 'card words', vsDataId: 'sm.gladius.combat-doctrines' },
      { name: 'Corsairs and Travelling Players', description: 'card words' },
    ],
    enhancements: [
      { name: "A'rgath, the King of Blades", points: 25, description: 'card words', vsDataId: 'sm.gladius.argath' },
      // A card printed among the Enhancements of an item its record types an Upgrade.
      { name: 'Vigil', points: 15, description: 'card words' },
    ],
    upgrades: [{ name: 'Assassins’ Eye', points: 10, description: null }],
    stratagems: [
      {
        id: 'sm.gladius.armour-of-contempt',
        name: 'Armour of Contempt',
        cp: 1,
        type: 'Battle Tactic',
        phases: ['shooting'],
        turn: 'opponent-turn',
      },
    ],
  }
  const listing = {
    optionId: 'gladius',
    vsDataId: 'sm.gladius',
    name: 'Gladius Task Force',
    rules: [
      { id: 'sm.gladius.combat-doctrines', name: 'Combat Doctrines' },
      { id: 'sm.gladius.shadow-legion', name: 'Shadow Legion' },
    ],
    enhancements: [
      { id: 'sm.gladius.argath', name: 'A’rgath, The King of Blades' },
      { id: 'sm.gladius.assassins-eye', name: 'Assassins’ Eye (Upgrade)' },
      // An Upgrade its record types as one, which the card prints as an Enhancement.
      { id: 'sm.gladius.vigil', name: 'Vigil (Upgrade)', upgrade: true as const },
    ],
    stratagems: [
      {
        id: 'sm.gladius.armour-of-contempt',
        name: 'Armour of Contempt',
        cp: 1,
        phases: ['shooting' as const],
        turn: 'opponent-turn' as const,
      },
      { id: 'sm.gladius.honour-the-chapter', name: 'Honour the Chapter', cp: 1, phases: ['fight' as const], turn: 'your-turn' as const },
    ],
  }
  const read = withVsDetachmentRecord(detail, listing)
  expect({
    rules: read.rules.map((rule) => [rule.name, rule.vsDataId ?? null, rule.description]),
    enhancements: read.enhancements.map((enhancement) => [enhancement.name, enhancement.points]),
    upgrades: read.upgrades.map((upgrade) => [upgrade.name, 'vsDataId' in upgrade ? upgrade.vsDataId : null, upgrade.description]),
    stratagems: read.stratagems.map((stratagem) => [stratagem.id, stratagem.type]),
  }).toEqual({
    rules: [
      ['Combat Doctrines', 'sm.gladius.combat-doctrines', 'card words'],
      ['Shadow Legion', 'sm.gladius.shadow-legion', null],
      ['Corsairs and Travelling Players', null, 'card words'],
    ],
    // VS Data's spelling differs from the card's only by case and apostrophe, so the card's stays.
    enhancements: [["A'rgath, the King of Blades", 25]],
    // Listed once, as an Upgrade with its card's words.
    upgrades: [
      ['Assassins’ Eye', 'sm.gladius.assassins-eye', null],
      ['Vigil', 'sm.gladius.vigil', 'card words'],
    ],
    stratagems: [
      ['sm.gladius.armour-of-contempt', 'Battle Tactic'],
      ['sm.gladius.honour-the-chapter', null],
    ],
  })
})

// Until the display names settle (P12b), a name VS Data spells in other letter case or apostrophes only, as "KEYWORDS" or
// "THE STAR CHILDREN’S BLESSINGS", keeps the card's. A rule's name keys the alerts players save for it, so a rule the
// catalogue misspells takes VS Data's name, which the Game Datacards cards it replaced printed.
it('keeps a card’s name where VS Data’s differs only by letter case or apostrophes, and takes VS Data’s otherwise', () => {
  const detail = {
    rules: [
      { name: 'Keywords', description: 'card words', vsDataId: 'sm.gladius.keywords' },
      { name: "The Star Children's Blessings", description: 'card words', vsDataId: 'sm.gladius.blessings' },
      { name: 'Synaptic Imperitives', description: 'catalogue words' },
    ],
    enhancements: [],
    upgrades: [],
    stratagems: [],
  }
  const listing = {
    optionId: 'gladius',
    vsDataId: 'sm.gladius',
    name: 'Gladius Task Force',
    rules: [
      { id: 'sm.gladius.keywords', name: 'KEYWORDS' },
      { id: 'sm.gladius.blessings', name: 'THE STAR CHILDREN’S BLESSINGS' },
      { id: 'sm.gladius.imperatives', name: 'Synaptic Imperatives' },
    ],
    enhancements: [],
    stratagems: [],
  }
  expect(withVsDetachmentRecord(detail, listing).rules.map((rule) => [rule.name, rule.description])).toEqual([
    ['Keywords', 'card words'],
    ["The Star Children's Blessings", 'card words'],
    ['Synaptic Imperatives', 'catalogue words'],
  ])
})
