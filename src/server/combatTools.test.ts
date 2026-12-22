import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ruleSummaryFinder } from './referenceSummaries'
import type { CanonicalCatalogue } from '../contracts/catalogue'
import { categories, points, shelfOf } from './catalogue.fixtures'
import { combatUnitsFor } from '../shared/combatUnits'
import type { ReferenceCorpus } from './referenceCorpus'
import type { LoadedRules } from '../shared/rules'

const profile = (id: string, name: string, typeName: string, values: Record<string, string>) => ({
  id,
  name,
  typeName,
  characteristics: Object.entries(values).map(([characteristic, $text]) => ({ name: characteristic, $text })),
})
const sizes = (min: number, max: number) => [
  { id: 'min', type: 'min' as const, value: min, field: 'selections', scope: 'parent' },
  { id: 'max', type: 'max' as const, value: max, field: 'selections', scope: 'parent' },
]
const gear = (id: string, name: string, values: Record<string, string>) => ({
  id: `${id}-gear`,
  name,
  type: 'upgrade' as const,
  constraints: sizes(1, 1),
  profiles: [profile(id, name, 'Ranged Weapons', values)],
})
const CARD_TOKEN = '⟦0123abcd:plain:0123456789abcdef⟧'
const loaded = shelfOf(
  {
    sharedSelectionEntries: [
      {
        id: 'detachment-wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'vanguard', name: 'Vanguard Spearhead', type: 'upgrade' }] },
        ],
      },
    ],
    selectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        categoryLinks: categories('Infantry'),
        costs: points(90),
        selectionEntries: [
          {
            id: 'trooper',
            name: 'Trooper',
            type: 'model',
            constraints: sizes(5, 10),
            profiles: [
              profile('trooper-stats', 'Trooper', 'Unit', { T: '4', Sv: '3+', W: '2' }),
              profile('rifle', 'Rifle', 'Ranged Weapons', { Range: '24"', A: '2', BS: '3+', S: '4', AP: '-1', D: '1' }),
              profile('knife', 'Knife', 'Melee Weapons', { A: '1', WS: '3+', S: '4', AP: '0', D: '1' }),
            ],
          },
        ],
      },
      {
        id: 'leader',
        name: 'Leader',
        type: 'model',
        categoryLinks: categories('Character'),
        profiles: [
          profile('leader-stats', 'Leader', 'Unit', { T: '4', Sv: '3+', W: '5' }),
          profile('pistol', 'Pistol', 'Ranged Weapons', { Range: '12"', A: '1', BS: '2+', S: '5', AP: '-1', D: '2' }),
          profile('leader-rule', 'Leader', 'Abilities', { Description: 'This model can be attached to the following units:\n■ Squad' }),
        ],
        selectionEntryGroups: [
          {
            id: 'enhancements',
            name: 'Enhancements',
            constraints: [{ id: 'enhancement-max', type: 'max' as const, value: 1, field: 'selections', scope: 'parent' }],
            selectionEntries: [
              {
                id: 'keen-eye',
                name: 'Keen Eye',
                type: 'upgrade',
                profiles: [
                  profile('keen-eye-rule', 'Keen Eye', 'Abilities', {
                    Description: 'Each time a model in this unit makes an attack, add 1 to the Hit roll.',
                  }),
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'banner',
        name: 'Banner',
        type: 'model',
        profiles: [
          profile('banner-stats', 'Banner', 'Unit', { T: '4', Sv: '3+', W: '3' }),
          profile('banner-aura', 'Rallying Banner (Aura)', 'Abilities', {
            Description:
              'While a friendly Infantry unit is within 6" of this model, each time a model in that unit makes an attack, add 1 to the Hit roll.',
          }),
        ],
      },
      {
        id: 'duellist',
        name: 'Duellist',
        type: 'model',
        costs: points(50),
        profiles: [
          profile('duellist-stats', 'Duellist', 'Unit', { T: '4', Sv: '3+', W: '5' }),
          profile('claw', 'Claw', 'Melee Weapons', { A: '4', WS: '3+', S: '4', AP: '0', D: '1' }),
          profile('harvester', 'Harvester', 'Melee Weapons', { A: '3', WS: '3+', S: '10', AP: '-3', D: '3' }),
        ],
      },
      {
        id: 'protector',
        name: 'Protector',
        type: 'model',
        categoryLinks: categories('Character'),
        profiles: [
          profile('protector-stats', 'Protector', 'Unit', { T: '6', Sv: '4+', W: '6' }),
          profile('cleaver', 'Cleaver', 'Melee Weapons', { A: '4', WS: '3+', S: '6', AP: '-1', D: '2' }),
          profile('protector-rule', 'Loyal', 'Abilities', { Description: 'This model can be attached to the following unit:\n■ Leader' }),
        ],
      },
      {
        id: 'beast',
        name: 'Beast',
        type: 'model',
        costs: points(150),
        profiles: [
          profile('beast-stats', 'Beast', 'Unit', { T: '8', Sv: '3+', W: '12' }),
          profile('claws', 'Claws', 'Melee Weapons', { A: '6', WS: '3+', S: '8', AP: '-2', D: 'D6+2' }),
        ],
      },
      {
        id: 'sentinel',
        name: 'Sentinel',
        type: 'model',
        profiles: [
          profile('sentinel-stats', 'Sentinel', 'Unit', { T: '4', Sv: '3+', W: '3' }),
          profile('halberd', 'Halberd', 'Melee Weapons', { A: '3', WS: '3+', S: '5', AP: '-1', D: '1' }),
          profile('sentinel-card', 'Card Rule', 'Abilities', { Description: CARD_TOKEN }),
          profile('sentinel-vengeful', 'Vengeful', 'Abilities', {
            Description:
              'While this unit is below its Starting Strength, each time a model in this unit makes an attack, add 1 to the Wound roll.',
          }),
        ],
      },
      {
        id: 'gunners',
        name: 'Gunners',
        type: 'unit',
        categoryLinks: categories('Infantry'),
        selectionEntryGroups: [
          {
            id: 'gunner-models',
            name: 'Models',
            defaultSelectionEntryId: 'gunner',
            constraints: sizes(3, 3),
            selectionEntries: [
              {
                id: 'gunner',
                name: 'Gunner',
                type: 'model',
                constraints: [{ id: 'gunner-max', type: 'max' as const, value: 3, field: 'selections', scope: 'parent' }],
                profiles: [profile('gunner-stats', 'Gunner', 'Unit', { T: '4', Sv: '3+', W: '2' })],
                selectionEntries: [gear('gun', 'Gun', { A: '2', BS: '3+', S: '4', AP: '0', D: '1' })],
              },
              {
                id: 'specialist',
                name: 'Specialist',
                type: 'model',
                constraints: [{ id: 'specialist-max', type: 'max' as const, value: 1, field: 'selections', scope: 'parent' }],
                profiles: [profile('specialist-stats', 'Specialist', 'Unit', { T: '4', Sv: '3+', W: '2' })],
                selectionEntries: [gear('plasma', 'Plasma gun', { A: '1', BS: '3+', S: '8', AP: '-3', D: '2' })],
              },
            ],
          },
        ],
      },
      {
        id: 'wraith',
        name: 'Wraith',
        type: 'model',
        profiles: [profile('wraith-stats', 'Wraith', 'Unit', { T: 'X', Sv: '4+', W: '3' })],
      },
      {
        id: 'oddity',
        name: 'Oddity',
        type: 'model',
        costs: points(40),
        profiles: [
          profile('oddity-stats', 'Oddity', 'Unit', { T: '4', Sv: '4+', W: '3' }),
          profile('warp-gun', 'Warp gun', 'Ranged Weapons', { A: '1', BS: '3+', S: '4', AP: '0', D: '1', Keywords: 'Unheard Of' }),
          profile('warp-blade', 'Warp blade', 'Melee Weapons', { A: '1', WS: '3+', S: '4', AP: '0', D: '1', Keywords: 'Unheard Of' }),
        ],
      },
    ],
  },
  // A chapter that fields its codex's units, as Ultramarines field Intercessors, and from its library
  // its own Beast, listed after the codex's like a chapter's own Watch Master.
  {
    name: 'Chapter',
    catalogueLinks: [
      { targetId: 'cat', importRootEntries: true },
      { targetId: 'cat-2', importRootEntries: true },
    ],
  },
  {
    name: 'Chapter library',
    library: true,
    selectionEntries: [
      {
        id: 'chapter-beast',
        name: 'Beast',
        type: 'model',
        profiles: [
          profile('chapter-beast-stats', 'Beast', 'Unit', { T: '8', Sv: '3+', W: '12' }),
          profile('chapter-claws', 'Claws', 'Melee Weapons', { A: '6', WS: '3+', S: '8', AP: '-2', D: 'D6+2' }),
        ],
      },
    ],
  },
)
const canonical = (id: string, name: string) => ({
  id,
  slug: name.toLowerCase(),
  name,
  catalogueId: 'cat',
  faction: 'Test',
  referenceRoute: { catalogueId: 'test', slug: name.toLowerCase() },
})
const document = (name: string) => ({
  id: `datasheet:test:${name.toLowerCase()}`,
  kind: 'datasheet' as const,
  title: name,
  faction: 'Test',
  url: `/factions/test/datasheets/${name.toLowerCase()}`,
  sections: [],
  revisions: { datacards: 'revision' },
  attribution: ['Community data'],
})
const documents = ['Squad', 'Leader', 'Protector', 'Beast', 'Oddity', 'Wraith', 'Sentinel', 'Banner', 'Duellist'].map(document)
const corpus: ReferenceCorpus = {
  catalogue: {
    format: 'praetorium.canonical-catalogue.v1',
    compilerVersion: 1,
    revisions: { datacards: 'revision' },
    datasheets: [
      canonical('squad', 'Squad'),
      canonical('leader', 'Leader'),
      canonical('protector', 'Protector'),
      canonical('beast', 'Beast'),
      canonical('oddity', 'Oddity'),
      canonical('wraith', 'Wraith'),
      canonical('sentinel', 'Sentinel'),
      canonical('banner', 'Banner'),
      canonical('duellist', 'Duellist'),
      {
        ...canonical('chapter-beast', 'Beast'),
        catalogueId: 'cat-1',
        faction: 'Chapter',
        referenceRoute: { catalogueId: 'chapter', slug: 'beast' },
      },
    ],
    detachments: [],
    ruleDocuments: [],
    issues: [],
  } as unknown as CanonicalCatalogue,
  documents,
  byId: new Map(documents.map((entry) => [entry.id, entry])),
  revision: 'snapshot',
  summaries: ruleSummaryFinder(null),
}

const { reference } = vi.hoisted(() => ({ reference: { corpus: null as ReferenceCorpus | null } }))
const { appRules, bookNames } = vi.hoisted(() => ({
  appRules: { value: null as LoadedRules | null },
  // A name a book gives an entry ID where its VS Data unit names it otherwise than another book's, by book then entry ID.
  bookNames: new Map<string, string>(),
}))
vi.mock('../shared/variantNames', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../shared/variantNames')>()
  return {
    ...actual,
    variantUnitName: (...args: Parameters<typeof actual.variantUnitName>) =>
      bookNames.get(`${args[2]}:${args[3]}`) ?? actual.variantUnitName(...args),
  }
})
vi.mock('./referenceApi', () => ({
  activeReferenceCorpus: async () => reference.corpus,
  currentFactionIds: async () => new Set(['cat', 'cat-1']),
}))
const SAVED_ROSTER = 'saved-roster'
const savedRoster = {
  name: 'Saved',
  catalogueId: 'cat',
  detachmentIds: [],
  disposition: null,
  limit: 2000,
  picks: [{ entryId: 'squad', models: 10, note: 'Hold the left flank' }, { entryId: 'leader', attachedTo: 0 }, { entryId: 'beast' }],
  prep: null,
}
// A list saved before its rules changed: Gunners with more Specialists than they now take, and a Squad past its size.
const STALE_ROSTER = 'stale-roster'
const staleRoster = {
  ...savedRoster,
  picks: [
    { entryId: 'gunners', spreads: { 'gunner-models': { gunner: 1, specialist: 2 } } },
    { entryId: 'squad', models: 12 },
  ],
}
// The stale Gunners as an ally from the Chapter's book, which a list of the codex's book takes.
const ALLY_ROSTER = 'ally-roster'
const allyRoster = { ...staleRoster, picks: [{ ...staleRoster.picks[0], catalogueId: 'cat-1' }] }
const sharedRosters: Record<string, object> = { [SAVED_ROSTER]: savedRoster, [STALE_ROSTER]: staleRoster, [ALLY_ROSTER]: allyRoster }
const PRIVATE_ROSTER = 'private-roster'
const OWNER = 'owner'
vi.mock('./app', () => ({
  app: () => ({
    catalogueFor: async () => loaded,
    rulesFor: async () => appRules.value,
    combatUnitsFor: async () => combatUnitsFor(loaded, null),
    service: {
      rosterService: { rosterAccess: async (id: string) => (sharedRosters[id] ? { roster: sharedRosters[id] } : null) },
      sealedEventService: {
        ownRoster: async (userId: string, id: string) => (userId === OWNER && id === PRIVATE_ROSTER ? savedRoster : null),
      },
    },
  }),
}))

// Their invulnerable saves are the catalogue's, as these units have no VS Data unit.
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => null }))

import { simulateCombat } from './combatTools'

beforeEach(() => {
  reference.corpus = corpus
})

const squad = { faction: 'test', unit: 'squad' }
const beast = { faction: 'Test', unit: 'Beast' }

it('refuses while reference data is unavailable', async () => {
  reference.corpus = null
  expect(await simulateCombat({ attacker: squad, defender: beast })).toMatchObject({ isError: true })
})

describe('a unit of a saved roster', () => {
  it('refuses naming the unit beside the roster', async () => {
    const result = await simulateCombat({ attacker: { roster: SAVED_ROSTER, entry: 1, unit: 'Squad' }, defender: beast })
    expect(result).toMatchObject({ isError: true })
  })
})
