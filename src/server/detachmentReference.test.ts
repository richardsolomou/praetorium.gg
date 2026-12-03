import { expect, it } from 'vitest'
import type { LoadedRules } from '../shared/rules'
import { bookOf, bookWithFacts, fixtureToken, withCards } from './catalogue.fixtures'
import { detachmentReference } from '../shared/detachmentReference'
import { vsRosterData } from '../shared/vsDataLegality'
import { vsCurrentOf } from '../shared/vsCurrent'

it('appends catalogue-only keyword definitions to detachment rule cards', () => {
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
    rules: [
      { name: 'Squadron Command', description: 'Card command.' },
      { name: 'Order', description: 'On My Signal.' },
    ],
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
    { name: 'Squadron Command', description: 'Card command.' },
    { name: 'Order', description: 'On My Signal.' },
    { bsdataId: 'keywords', name: 'Keywords', description: 'Units gain the Armoured Skirmisher keyword.' },
  ])
})

it('leaves core rules and respelt card rules out of the detachment rules', () => {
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
    rules: [{ name: 'Hyper-adaptations', description: 'Card adaptations.' }],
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
    { name: 'Hyper-adaptations', description: 'Card adaptations.' },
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

  expect(detachmentReference(loaded, rules, 'cat', 'skyshroud-spearhead')?.upgrades).toEqual([
    {
      name: 'Deepening Madness',
      points: 20,
      description: '**Destroyer Cult Mounted** unit only. This unit’s ranged attacks have [ASSAULT].',
    },
    {
      name: 'Recursive Reanimation',
      points: 5,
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
    rules: [{ name: 'Combat Doctrines', description: 'Card rule.' }],
    enhancements: [],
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

  expect(detachmentReference(loaded, rules, 'cat', 'gladius-task-force')?.rules).toEqual(detail.rules)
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

it('prices an Enhancement a VS Data-priced Detachment leaves out at the field manual’s points, before the card’s', () => {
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

  expect(detachmentReference(loaded, rules, 'cat', 'black-spear-task-force')?.enhancements[0]?.points).toBe(20)
})

it('finds a Detachment VS Data renames under its new slug and, for links from before, its old one', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        detachment: { 'host.brood': record('Brood Brothers Auxilia', { faction: 'host' }) },
        unit: { 'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }) },
      },
    },
    { books: { cat: 'host' }, detachments: { brood: 'host.brood' }, units: { squad: 'host.squad' }, enhancements: {} },
    null,
    (id) => ({ squad: 'Squad' })[id],
  )
  const book = bookOf({
    selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit' }],
    sharedSelectionEntries: [
      {
        id: 'wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          { id: 'choices', name: 'Detachment', selectionEntries: [{ id: 'brood', name: 'Brood Brother Auxilia', type: 'upgrade' }] },
        ],
      },
    ],
  })
  const loaded = { ...book, vsRoster, vs: vsCurrentOf(vsRoster, 'test') }
  const card = { name: 'Brotherhood', description: 'Card rule.' }
  const detail = {
    id: 'brood',
    name: 'Brood Brothers Auxilia',
    points: 0,
    dispositions: [],
    rules: [card],
    enhancements: [],
    upgrades: [],
    stratagems: [],
  }
  const rules = {
    attribution: 'Community data',
    factionKeys: new Map(),
    detachmentReferences: new Map([
      [
        'test-catalogue',
        new Map([['brood-brothers-auxilia', { enhancements: 0, upgrades: 0, stratagems: 0, points: 0, dispositions: [] }]]),
      ],
    ]),
    detachmentDetails: new Map([['test-catalogue', new Map([['brood-brothers-auxilia', detail]])]]),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules

  expect([
    detachmentReference(loaded, rules, 'cat', 'brood-brothers-auxilia')?.rules,
    detachmentReference(loaded, rules, 'cat', 'brood-brother-auxilia')?.rules,
  ]).toEqual([[card], [card]])
})
