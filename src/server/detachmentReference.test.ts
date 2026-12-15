import { expect, it } from 'vitest'
import type { LoadedRules } from '../shared/rules'
import { bookOf, bookWithFacts, fixtureToken, withCards } from './catalogue.fixtures'
import { detachmentReference } from '../shared/detachmentReference'
import { vsRosterData } from '../shared/vsDataLegality'

it("lists the catalogue's rules, keyword definitions among them, for a Detachment VS Data has no record of", () => {
  const loaded = bookOf({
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
                id: 'armoured-infantry',
                name: 'Armoured Infantry',
                type: 'upgrade',
                rules: [
                  { id: 'command', name: 'Squadron Command', description: 'Catalogue command.' },
                  { id: 'keywords', name: 'Keywords', description: 'Units gain the Armoured Skirmisher keyword.' },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  const detail = {
    id: 'armoured-infantry',
    name: 'Armoured Infantry',
    points: 2,
    dispositions: [],
    rules: [],
    enhancements: [],
    upgrades: [],
    stratagems: [],
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map([
      ['test-catalogue', new Map([['armoured-infantry', { enhancements: 0, upgrades: 0, stratagems: 0, points: 2, dispositions: [] }]])],
    ]),
    detachmentDetails: new Map([['test-catalogue', new Map([['armoured-infantry', detail]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules

  expect(detachmentReference(loaded, rules, 'cat', 'armoured-infantry')?.rules).toEqual([
    { bsdataId: 'command', name: 'Squadron Command', description: 'Catalogue command.' },
    { bsdataId: 'keywords', name: 'Keywords', description: 'Units gain the Armoured Skirmisher keyword.' },
  ])
})

it('leaves core rules out of the detachment rules', () => {
  const loaded = bookOf({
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
                id: 'invasion-fleet',
                name: 'Invasion Fleet',
                type: 'upgrade',
                infoLinks: [{ id: 'lethal-link', name: 'Lethal Hits', targetId: 'lethal', type: 'rule' }],
                rules: [{ id: 'adaptions', name: 'Hyper Adaptions', description: 'Catalogue adaptations.' }],
              },
            ],
          },
        ],
      },
    ],
  })
  loaded.index.rules.set('lethal', { id: 'lethal', name: 'Lethal Hits', description: 'Core lethal hits.' })
  loaded.index.ruleCatalogueOf.set('lethal', 'gs')
  const detail = {
    id: 'invasion-fleet',
    name: 'Invasion Fleet',
    points: 3,
    dispositions: [],
    rules: [],
    enhancements: [],
    upgrades: [],
    stratagems: [],
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map([
      ['test-catalogue', new Map([['invasion-fleet', { enhancements: 0, upgrades: 0, stratagems: 0, points: 3, dispositions: [] }]])],
    ]),
    detachmentDetails: new Map([['test-catalogue', new Map([['invasion-fleet', detail]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules

  expect(detachmentReference(loaded, rules, 'cat', 'invasion-fleet')?.rules).toEqual([
    { bsdataId: 'adaptions', name: 'Hyper Adaptions', description: 'Catalogue adaptations.' },
  ])
})

it('shows unit upgrade eligibility when the catalogue only describes the effect', () => {
  const loaded = bookOf({
    sharedSelectionEntries: [
      {
        id: 'wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          {
            id: 'choices',
            name: 'Detachment',
            selectionEntries: [{ id: 'skyshroud', name: 'Skyshroud Spearhead', type: 'upgrade' }],
          },
        ],
      },
      ...[
        { id: 'madness', name: 'Deepening Madness', effect: 'This unit’s ranged attacks have [ASSAULT].' },
        { id: 'reanimation', name: 'Recursive Reanimation', effect: 'When this unit reanimates, +1 to the roll.' },
      ].map(({ id, name, effect }) => ({
        id,
        name,
        type: 'upgrade' as const,
        profiles: [{ id: `${id}-ability`, name, characteristics: [{ name: 'Description', $text: effect }] }],
      })),
    ],
  })
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map([
      ['test-catalogue', new Map([['skyshroud-spearhead', { enhancements: 0, upgrades: 2, stratagems: 0, points: 1, dispositions: [] }]])],
    ]),
    detachmentDetails: new Map([
      [
        'test-catalogue',
        new Map([
          [
            'skyshroud-spearhead',
            {
              id: 'skyshroud-spearhead',
              name: 'Skyshroud Spearhead',
              points: 1,
              dispositions: [],
              rules: [],
              enhancements: [],
              upgrades: [
                {
                  name: 'Deepening Madness',
                  points: 20,
                  description: '**Destroyer Cult Mounted** unit only. This unit’s ranged attacks have **[ASSAULT]**.',
                },
                {
                  name: 'Recursive Reanimation',
                  points: 5,
                  description: '**Tomb Blades** unit only. When this unit reanimates, +1 to the roll.',
                },
              ],
              stratagems: [],
            },
          ],
        ]),
      ],
    ]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules

  // VS Data prices neither, so neither shows points.
  expect(detachmentReference(loaded, rules, 'cat', 'skyshroud-spearhead')?.upgrades).toEqual([
    {
      name: 'Deepening Madness',
      points: null,
      description: '**Destroyer Cult Mounted** unit only. This unit’s ranged attacks have [ASSAULT].',
    },
    {
      name: 'Recursive Reanimation',
      points: null,
      description: '**Tomb Blades** unit only. When this unit reanimates, +1 to the roll.',
    },
  ])
})

it('shows the linked weapon profile when an enhancement ends by naming its weapon', () => {
  const loaded = bookWithFacts(
    {
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            { id: 'choices', name: 'Detachment', selectionEntries: [{ id: 'assault', name: 'Assault Brethren', type: 'upgrade' }] },
          ],
        },
        {
          id: 'imperiums-sword',
          name: "Imperium's Sword",
          type: 'upgrade',
          profiles: [
            {
              id: 'sword-ability',
              name: "Imperium's Sword",
              characteristics: [{ name: 'Description', $text: 'This model has the following weapon:' }],
            },
          ],
          entryLinks: [{ id: 'sword-weapon-link', name: "Imperium's Sword", type: 'selectionEntry', targetId: 'sword-weapon' }],
        },
        {
          id: 'sword-weapon',
          name: "Imperium's Sword",
          type: 'upgrade',
          profiles: [
            {
              id: 'sword-profile',
              name: "Imperium's Sword",
              typeName: 'Melee Weapons',
              characteristics: [
                { name: 'Range', $text: 'Melee' },
                { name: 'A', $text: '6' },
                { name: 'WS', $text: '2+' },
                { name: 'S', $text: '7' },
                { name: 'AP', $text: '-3' },
                { name: 'D', $text: '3' },
              ],
            },
          ],
        },
      ],
    },
    { 'This model has the following weapon:': { upgradesWeapon: true } },
  )
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map([
      [
        'test-catalogue',
        new Map([
          [
            'assault-brethren',
            {
              id: 'assault',
              name: 'Assault Brethren',
              points: 1,
              dispositions: [],
              rules: [],
              enhancements: [
                {
                  name: "Imperium's Sword",
                  points: 20,
                  description: 'This model has the following weapon:',
                  eligibility: { anyOf: [[]], excluded: [] },
                },
              ],
              upgrades: [],
              stratagems: [],
            },
          ],
        ]),
      ],
    ]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules

  expect(detachmentReference(loaded, rules, 'cat', 'assault-brethren')?.enhancements[0]?.description).toBe(
    `${fixtureToken('This model has the following weapon:')}\n\n**Imperium's Sword** — Range Melee · A 6 · WS 2+ · S 7 · AP -3 · D 3`,
  )
})

it("shows offered catalogue rules and VS Data's points when the chapter has no detachment card", () => {
  const loaded = bookOf({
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
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map(),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules

  expect(detachmentReference(loaded, rules, 'cat', 'anvil-siege-force')).toMatchObject({
    name: 'Anvil Siege Force',
    points: 2,
    rules: [{ name: 'Shield of the Imperium', description: 'Hold the line.' }],
    enhancements: [],
    stratagems: [],
  })
})

it('shows a faction-scoped shared card for an offered chapter copy', () => {
  const loaded = bookOf({
    sharedSelectionEntries: [
      {
        id: 'wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          {
            id: 'choices',
            name: 'Detachment',
            selectionEntries: [{ id: 'gladius', name: 'Gladius Task Force', type: 'upgrade' }],
          },
        ],
      },
    ],
  })
  loaded.factionContents.set('test-catalogue', withCards('Test catalogue', []))
  const detail = {
    id: 'gladius',
    name: 'Gladius Task Force',
    points: 1,
    dispositions: [],
    rules: [],
    enhancements: [{ name: 'Artificer Armour', points: 10, description: 'Card enhancement.', eligibility: null }],
    upgrades: [],
    stratagems: [],
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map([['test-catalogue', new Map([['gladius-task-force', detail]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules

  expect(detachmentReference(loaded, rules, 'cat', 'gladius-task-force')?.enhancements[0]?.description).toBe('Card enhancement.')
})

it('shows an enhancement VS Data prices under another name once, by its VS Data id', () => {
  const loaded = bookOf({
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
  loaded.vsPoints = {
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
  }
  const detail = {
    id: 'black-spear-task-force',
    name: 'Black Spear Task Force',
    points: 1,
    dispositions: [],
    rules: [],
    enhancements: [{ name: 'The Thief of Secrets', points: 15, description: null, eligibility: null, vsDataId: thief }],
    upgrades: [],
    stratagems: [],
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map([['test-catalogue', new Map([['black-spear-task-force', detail]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules

  expect(detachmentReference(loaded, rules, 'cat', 'black-spear-task-force')?.enhancements).toEqual([
    { name: 'The Thief of Secrets', points: 10, description: null, vsDataId: thief },
  ])
})

it('shows no points for an Enhancement VS Data does not price, never the field manual’s or the card’s', () => {
  const loaded = bookOf({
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
  loaded.vsPoints = {
    books: {},
    factions: {},
    units: {},
    detachments: { 'black-spear': { faction: 'deathwatch', name: 'Black Spear Task Force', dp: 1, enhancements: [] } },
  }
  loaded.mfm = new Map([
    [
      'test-catalogue',
      {
        slug: 'test-catalogue',
        version: '1.6',
        units: [],
        detachments: [{ name: 'Black Spear Task Force', dp: 1, enhancements: [{ name: 'Thief of Secrets', points: 20 }] }],
      },
    ],
  ])
  const detail = {
    id: 'black-spear-task-force',
    name: 'Black Spear Task Force',
    points: 1,
    dispositions: [],
    rules: [],
    enhancements: [{ name: 'Thief of Secrets', points: 15, description: null, eligibility: null }],
    upgrades: [],
    stratagems: [],
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map([['test-catalogue', new Map([['black-spear-task-force', detail]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules

  expect(detachmentReference(loaded, rules, 'cat', 'black-spear-task-force')?.enhancements[0]?.points).toBeNull()
})

it("suggests an empty alert for a rule held under another Army Faction, so the editor doesn't read the card's words", () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const book = bookOf({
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

it('links the rules a Stratagem’s VS Data record references', () => {
  const book = bookOf({
    sharedRules: [{ id: 'lethal-hits', name: 'Lethal Hits', description: 'Critical Hits wound automatically.' }],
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
    { release: 'test', rulesVersion: { edition: '11th', update: 'test' }, unavailable: [], points: [], definitions: {} },
    { books: {}, detachments: {}, units: {}, enhancements: {} },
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
    detachmentReferences: new Map(),
    detachmentDetails: new Map([['test-catalogue', new Map([['shield-host', card]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules
  const reference = detachmentReference(
    { ...book, vsRoster: { ...vsRoster, facts: { 'ability:host.shield.strike': { references: ['Lethal Hits'] } } } },
    rules,
    'cat',
    'shield-host',
  )

  expect(reference?.keywordRules.map((rule) => rule.name)).toEqual(['Lethal Hits'])
})
