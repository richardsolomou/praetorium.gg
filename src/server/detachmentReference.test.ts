import { expect, it } from 'vitest'
import type { LoadedRules } from '../shared/rules'
import { bookOf } from './catalogue.fixtures'
import { detachmentReference } from '../shared/detachmentReference'
import { vsRosterData } from '../shared/vsDataLegality'

/** A datasheet of the book's own, which gives it a faction page for its Detachments' pages to sit under. */
const datasheet = { id: 'squad', name: 'Squad', type: 'unit' as const }

it("lists no rows a card or the catalogue prints for a Detachment VS Data has no record of, at VS Data's points", () => {
  const loaded = bookOf({
    selectionEntries: [datasheet],
    sharedSelectionEntries: [
      {
        id: 'wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          {
            id: 'choices',
            name: 'Detachment',
            selectionEntries: [
              {
                id: 'anvil',
                name: 'Anvil Siege Force',
                type: 'upgrade',
                rules: [{ id: 'shield', name: 'Shield of the Imperium', description: 'Hold the line.' }],
              },
            ],
          },
        ],
      },
    ],
  })
  loaded.vsPoints = {
    books: {},
    factions: {},
    units: {},
    detachments: { anvil: { faction: 'host', name: 'Anvil Siege Force', dp: 2, enhancements: [] } },
  }
  const detail = {
    id: 'anvil-siege-force',
    name: 'Anvil Siege Force',
    points: 1,
    dispositions: [],
    rules: [],
    enhancements: [{ name: 'Artificer Armour', points: 10, description: 'Card enhancement.', eligibility: null }],
    upgrades: [{ name: 'Siege Shield', points: 5, description: 'Card upgrade.' }],
    stratagems: [],
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map([['test-catalogue', new Map([['anvil-siege-force', detail]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules

  expect(detachmentReference(loaded, rules, 'cat', 'anvil-siege-force')).toMatchObject({
    name: 'Anvil Siege Force',
    points: 2,
    rules: [],
    enhancements: [],
    upgrades: [],
    keywordRules: [],
  })
})

it('shows an enhancement VS Data prices under another name once, by its VS Data id', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const book = bookOf({
    selectionEntries: [datasheet],
    sharedSelectionEntries: [
      {
        id: 'wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          {
            id: 'choices',
            name: 'Detachment',
            selectionEntries: [{ id: 'black-spear', name: 'Black Spear Task Force', type: 'upgrade' }],
          },
        ],
      },
    ],
  })
  const thief = 'deathwatch.black-spear-task-force.the-thief-of-secrets'
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { deathwatch: record('Deathwatch', {}) },
        detachment: {
          'deathwatch.black-spear-task-force': record('Black Spear Task Force', {
            faction: 'deathwatch',
            rules: [],
            enhancements: [thief],
          }),
        },
        enhancement: { [thief]: record('The Thief of Secrets', { detachment: 'deathwatch.black-spear-task-force', type: 'model' }) },
      },
    },
    { books: { cat: 'deathwatch' }, detachments: { 'black-spear': 'deathwatch.black-spear-task-force' }, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  const loaded = {
    ...book,
    vsRoster,
    vsPoints: {
      books: {},
      factions: {},
      units: {},
      detachments: {
        'black-spear': {
          faction: 'deathwatch',
          name: 'Black Spear Task Force',
          dp: 1,
          enhancements: [{ name: 'Thief of Secrets', points: 10, id: thief }],
          enhancementIds: { 'thief-option': thief },
        },
      },
    },
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map(),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules

  expect(detachmentReference(loaded, rules, 'cat', 'black-spear-task-force')?.enhancements).toEqual([
    { name: 'The Thief of Secrets', points: 10, description: null, vsDataId: thief },
  ])
})

it("suggests an empty alert for a rule held under another Army Faction, so the editor doesn't read the card's words", () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const book = bookOf({
    selectionEntries: [datasheet],
    sharedSelectionEntries: [
      {
        id: 'wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          {
            id: 'choices',
            name: 'Detachment',
            selectionEntries: [
              {
                id: 'shield',
                name: 'Shield Host',
                type: 'upgrade',
                rules: [{ id: 'ward', name: 'Ward', description: 'At the start of your Command phase, hold the line.' }],
              },
            ],
          },
        ],
      },
    ],
  })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        // The book's own datasheets print HOST, its lists' one Army Faction.
        unit: { 'host.sentinel': record('Sentinel', { faction: 'host', factionKeywords: ['HOST'], keywords: [], sizes: [1] }) },
        detachment: { 'host.shield': record('Shield Host', { faction: 'host', rules: ['host.shield.ward'] }) },
      },
    },
    { books: { cat: 'host' }, detachments: { shield: 'host.shield' }, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  const timings = [{ moment: 'turn-start' as const, phase: null, turn: 'your-turn' as const }]
  const card = {
    id: 'shield-host',
    name: 'Shield Host',
    points: null,
    dispositions: [],
    rules: [],
    enhancements: [],
    upgrades: [],
    stratagems: [],
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map([['test-catalogue', new Map([['shield-host', card]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules
  const reminderOf = (armyFaction: string) => {
    const found = detachmentReference(
      {
        ...book,
        vsRoster: {
          ...vsRoster,
          facts: {
            'ability:host.shield.ward': { reminder: { timings }, armyFaction },
          },
          abilities: { records: { byId: {}, bySheet: {} }, names: { 'host.shield.ward': 'Ward' } },
        },
      },
      rules,
      'cat',
      'shield-host',
    )?.rules.find((rule) => rule.name === 'Ward')
    return found && 'reminder' in found ? found.reminder : undefined
  }

  expect([reminderOf('Host'), reminderOf('Other Host')]).toEqual([{ timings }, { timings: [] }])
})

it("lists a Detachment's rows by its VS Data record: rules the catalogue doesn't print, and an Upgrade no option offers at its record's points and without its card's words", () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const book = bookOf({
    selectionEntries: [datasheet],
    sharedSelectionEntries: [
      {
        id: 'wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          { id: 'choices', name: 'Detachment', selectionEntries: [{ id: 'shield', name: 'Shield Host', type: 'upgrade' }] },
        ],
      },
    ],
  })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [
        {
          id: 'test',
          factions: [
            {
              id: 'host',
              detachments: [{ id: 'host.shield', dp: 2, enhancements: [{ id: 'host.shield.aegis', upgrade: true, points: 10 }] }],
              units: [],
            },
          ],
        },
      ],
      definitions: {
        faction: { host: record('Host', {}) },
        detachment: {
          'host.shield': record('Shield Host', {
            faction: 'host',
            rules: ['host.shield.ward', 'host.shield.vigil'],
            enhancements: ['host.shield.aegis'],
          }),
        },
        enhancement: {
          'host.shield.aegis': record('Aegis (Upgrade)', { detachment: 'host.shield', type: 'upgrade', eligibility: { anyOf: [] } }),
        },
      },
    },
    { books: { cat: 'host' }, detachments: { shield: 'host.shield' }, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  // VS Data's record lists Ward and Vigil, which the catalogue prints no rule for, and the Aegis Upgrade, which no catalogue
  // option offers. The card prints Aegis, but it shows its record's summary, so its card's words go.
  const card = {
    id: 'shield-host',
    name: 'Shield Host',
    points: null,
    dispositions: [],
    rules: [],
    enhancements: [],
    upgrades: [{ name: 'Aegis', points: 5, description: 'card words' }],
    stratagems: [],
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map([['test-catalogue', new Map([['shield-host', card]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules
  const reference = detachmentReference(
    {
      ...book,
      vsRoster: {
        ...vsRoster,
        abilities: { records: { byId: {}, bySheet: {} }, names: { 'host.shield.ward': 'Ward', 'host.shield.vigil': 'Vigil' } },
      },
    },
    rules,
    'cat',
    'shield-host',
  )

  expect({
    rules: reference?.rules.map((rule) => [rule.name, rule.vsDataId ?? null]),
    enhancements: reference?.enhancements,
    upgrades: reference?.upgrades.map((upgrade) => [upgrade.name, upgrade.points, upgrade.vsDataId ?? null, upgrade.description]),
  }).toEqual({
    rules: [
      ['Ward', 'host.shield.ward'],
      ['Vigil', 'host.shield.vigil'],
    ],
    enhancements: [],
    upgrades: [['Aegis', 10, 'host.shield.aegis', null]],
  })
})

it('says who may take each Enhancement as its keyword selectors admit, where `nonCharacters` still names CHARACTER in each', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const book = bookOf({
    selectionEntries: [datasheet],
    sharedSelectionEntries: [
      {
        id: 'wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          { id: 'choices', name: 'Detachment', selectionEntries: [{ id: 'shield', name: 'Shield Host', type: 'upgrade' }] },
        ],
      },
    ],
  })
  const enhancement = (name: string, eligibility: Record<string, unknown>) =>
    record(name, { detachment: 'host.shield', type: 'model', eligibility })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [
        {
          id: 'test',
          factions: [
            {
              id: 'host',
              detachments: [
                {
                  id: 'host.shield',
                  dp: 2,
                  enhancements: [
                    { id: 'host.shield.raider', points: 10 },
                    { id: 'host.shield.banner', points: 15 },
                  ],
                },
              ],
              units: [],
            },
          ],
        },
      ],
      definitions: {
        faction: { host: record('Host', {}) },
        detachment: {
          'host.shield': record('Shield Host', { faction: 'host', rules: [], enhancements: ['host.shield.raider', 'host.shield.banner'] }),
        },
        enhancement: {
          // As Archraider: `nonCharacters` lifts the implicit CHARACTER, but its one selector names CHARACTER again.
          'host.shield.raider': enhancement('Raider', {
            anyOf: [{ keywords: ['INFANTRY', 'CHARACTER'] }],
            nonCharacters: true,
            epicHeroes: true,
          }),
          'host.shield.banner': enhancement('Banner', { anyOf: [{ keywords: ['INFANTRY'] }], nonCharacters: true }),
        },
      },
    },
    { books: { cat: 'host' }, detachments: { shield: 'host.shield' }, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  const card = {
    id: 'shield-host',
    name: 'Shield Host',
    points: null,
    dispositions: [],
    rules: [],
    enhancements: [],
    upgrades: [],
    stratagems: [],
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map([['test-catalogue', new Map([['shield-host', card]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules
  const reference = detachmentReference({ ...book, vsRoster }, rules, 'cat', 'shield-host')

  expect(reference?.enhancements.map((listed) => [listed.name, listed.bearer])).toEqual([
    ['Banner', 'any unit, CHARACTER or not, that is not an EPIC HERO'],
    ['Raider', 'a CHARACTER, EPIC HEROES included'],
  ])
})

it('links the rules a Detachment rule’s and a Stratagem’s VS Data records reference', () => {
  const book = bookOf({
    selectionEntries: [datasheet],
    sharedRules: [
      { id: 'lethal-hits', name: 'Lethal Hits', description: 'Critical Hits wound automatically.' },
      { id: 'sustained-hits', name: 'Sustained Hits', description: 'Critical Hits score extra hits.' },
    ],
    sharedSelectionEntries: [
      {
        id: 'wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          { id: 'choices', name: 'Detachment', selectionEntries: [{ id: 'shield', name: 'Shield Host', type: 'upgrade' }] },
        ],
      },
    ],
  })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: { name: 'Host', data: { formatVersion: 2 } } },
        detachment: {
          'host.shield': {
            name: 'Shield Host',
            data: { formatVersion: 2, faction: 'host', rules: ['host.shield.ward'], stratagems: ['host.shield.strike'] },
          },
        },
      },
    },
    { books: { cat: 'host' }, detachments: { shield: 'host.shield' }, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  // The Stratagem holds no words: the rules it names are its record's.
  const strike = { id: 'host.shield.strike', name: 'Strike', cp: 1, type: 'Battle Tactic', phases: [], turn: null }
  const card = {
    id: 'shield-host',
    name: 'Shield Host',
    points: null,
    dispositions: [],
    rules: [],
    enhancements: [],
    upgrades: [],
    stratagems: [strike],
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    byDetachment: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map([['test-catalogue', new Map([['shield-host', card]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules
  const reference = detachmentReference(
    {
      ...book,
      vsRoster: {
        ...vsRoster,
        abilities: { records: { byId: {}, bySheet: {} }, names: { 'host.shield.ward': 'Ward' } },
        facts: {
          'ability:host.shield.ward': { references: ['Sustained Hits'] },
          'ability:host.shield.strike': { references: ['Lethal Hits'] },
        },
      },
    },
    rules,
    'cat',
    'shield-host',
  )

  expect(reference?.keywordRules.map((rule) => rule.name).toSorted()).toEqual(['Lethal Hits', 'Sustained Hits'])
})
