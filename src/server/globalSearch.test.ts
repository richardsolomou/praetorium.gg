import { describe, expect, it } from 'vitest'
import { categories, fixtureToken, points, shelfOf } from './catalogue.fixtures'
import { compileCanonicalCatalogue } from './canonicalCatalogue'
import { compiledGlobalSearchIndex, publishedSearchIndex, searchEverything } from './globalSearch'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { LoadedRules } from '../shared/rules'
import { vsRosterData } from '../shared/vsDataLegality'
import type { RuleDocument, RuleSummary } from '../contracts/rules'
import type { VsDataUnits } from '../shared/vsData'
import type { VsDataSummaries } from './vsDataSummaries'
import { searchAll } from '../core/referenceSearch'
import { intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const summary = (text: string): RuleSummary => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })

/**
 * One pinned release as `ruleSummaryFinder` reads it: each unit and ability by VS Data id, and each BSData alias, with
 * the summaries `byKey` reads by record key, as a retired key reads the record replacing it, and the weapon and core
 * abilities' by `kind:id` (`core`).
 */
const releaseOf = (units: Partial<VsDataUnits>, byKey: Record<string, RuleSummary> = {}, core: Record<string, RuleSummary> = {}) =>
  ({
    holderOf: () => null,
    editionOfFile: () => null,
    unitsIn: () => ({ units: {}, abilities: {}, aliases: {}, ...units }),
    recordsIn: () => null,
    summariesByKey: (_edition: string | null, keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, byKey[key] ?? null])),
    abilities: () => core,
    coreRules: () => ({}),
    summariesIn: () => ({ records: {}, texts: {}, entries: {} }),
  }) as Partial<VsDataSummaries> as VsDataSummaries

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })

/**
 * `catalogue` with the VS Data units its book's datasheets stand for, by entry ID, each with the core abilities it types,
 * and the VS Data ability each ability profile, by BSData id, is keyed to (`abilities`).
 */
function withVsData(
  catalogue: LoadedCatalogue,
  units: Record<string, { id: string; name: string; coreAbilities?: Record<string, unknown>[] }>,
  abilities: Record<string, string> = {},
): LoadedCatalogue {
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { necrons: record('Necrons') },
        unit: Object.fromEntries(
          Object.values(units).map(({ id, name, coreAbilities = [] }) => [
            id,
            record(name, { faction: 'necrons', keywords: [], sizes: [1], coreAbilities }),
          ]),
        ),
      },
    },
    {
      books: {},
      detachments: {},
      units: Object.fromEntries(Object.entries(units).map(([entryId, { id }]) => [entryId, id])),
      enhancements: {},
    },
    null,
    (entryId) => units[entryId]?.name,
  )
  const byId = Object.fromEntries(Object.entries(abilities).map(([profile, id]) => [profile, `ability:${id}`]))
  return { ...catalogue, vsRoster: { ...vsRoster, abilities: { records: { byId, bySheet: {} }, names: {} } } }
}

/** A Strategist whose Grand Strategist VS Data keys to its unit's record, which says it gains 1 CP. */
function keyedStrategist() {
  const catalogue = withVsData(
    shelfOf({
      name: 'Necrons',
      selectionEntries: [
        {
          id: 'strategist',
          name: 'Strategist',
          type: 'model',
          costs: points(100),
          profiles: [ability('grand-strategist', 'Grand Strategist', fixtureToken('Printed words of Grand Strategist.'))],
        },
      ],
    }),
    { strategist: { id: 'necrons.strategist', name: 'Strategist' } },
    { 'grand-strategist': 'necrons.strategist.grand-strategist' },
  )
  const summaries = releaseOf({ abilities: { 'necrons.strategist.grand-strategist': summary('You gain 1 CP in your Command phase.') } })
  return { catalogue, summaries }
}

const ability = (id: string, name: string, text: string) => ({
  id,
  name,
  typeName: 'Abilities',
  characteristics: [{ name: 'Description', $text: text }],
})

it('links preview search results through the stable faction path', () => {
  const catalogue = shelfOf({
    id: 'custodes-codex~book',
    name: 'Adeptus Custodes',
    selectionEntries: [{ id: 'guard', name: 'Custodian Guard', type: 'unit', costs: points(240) }],
  })
  catalogue.edition = {
    id: 'custodes-codex',
    name: 'Custodes codex',
    status: 'preview',
    default: false,
    catalogueIds: ['book'],
    releases: [{ at: 1, status: 'preview' }],
  }
  const index = compiledGlobalSearchIndex(catalogue, null)
  expect([...index.factions, ...index.datasheets].map((entry) => entry.result.href)).toEqual([
    '/factions/adeptus-custodes',
    '/factions/adeptus-custodes/datasheets/custodian-guard',
  ])
})

describe('global datasheet search', () => {
  it('does not attribute a generic faction rule effect to every unit', async () => {
    const catalogue = shelfOf({
      name: 'Necrons',
      rules: [{ id: 'army-rule', name: 'Army rule', description: 'You gain 1 CP.' }],
      selectionEntries: [
        {
          id: 'warrior',
          name: 'Warrior',
          type: 'model',
          costs: points(10),
          infoLinks: [{ id: 'army-rule-link', targetId: 'army-rule', name: 'Army rule', type: 'rule' }],
        },
      ],
    })
    const results = await searchEverything('gain 1cp', { catalogue, rules: null, own: async () => null })
    expect(results.filter((result) => result.group === 'Datasheets')).toEqual([])
  })
  it('returns every matching datasheet beyond the former twelve-result cap', async () => {
    const catalogue = shelfOf({
      name: 'Necrons',
      selectionEntries: Array.from({ length: 60 }, (_, index) => ({
        id: `unit-${index}`,
        name: `Guard ${index}`,
        type: 'model' as const,
        costs: points(10),
      })),
    })
    const results = await searchEverything('guard', { catalogue, rules: null, own: async () => null })
    expect(results.filter((result) => result.group === 'Datasheets')).toHaveLength(60)
  })
  it('finds a datasheet by what the VS Data record its ability is keyed to says, or the one replacing a retired record', async () => {
    const { catalogue, summaries } = keyedStrategist()
    const datasheets = async (query: string, release: VsDataSummaries) =>
      (
        await searchEverything(query, {
          catalogue: null,
          catalogueIndex: compiledGlobalSearchIndex(catalogue, null, release),
          rules: null,
          own: async () => null,
        })
      )
        .filter((result) => result.group === 'Datasheets')
        .map(({ label, matchReasons }) => ({ label, matchReasons }))
    expect(await datasheets('gain 1cp command phase', summaries)).toEqual([
      { label: 'Strategist', matchReasons: [{ kind: 'ability', value: 'Grand Strategist' }] },
    ])
    // The release retired the record the profile is keyed to: the record replacing it says what the ability does.
    const replaced = releaseOf({}, { 'ability:necrons.strategist.grand-strategist': summary('Re-roll one Hit roll each phase.') })
    expect(await datasheets('re-roll one hit roll', replaced)).toEqual([
      { label: 'Strategist', matchReasons: [{ kind: 'ability', value: 'Grand Strategist' }] },
    ])
  })
  it('reads no effect from an ability no VS Data id keys, whatever its BSData alias, printed words or name would join', async () => {
    const catalogue = shelfOf({
      name: 'Necrons',
      selectionEntries: [
        {
          id: 'strategist',
          name: 'Strategist',
          type: 'model',
          costs: points(100),
          profiles: [
            ability('grand-strategist', 'Grand Strategist', fixtureToken('Printed words of Grand Strategist.')),
            ability('lethal-hits', 'Lethal Hits', fixtureToken('Printed words of Lethal Hits.')),
          ],
        },
      ],
    })
    const summaries = releaseOf(
      {
        abilities: { 'necrons.strategist.grand-strategist': summary('You gain 1 CP in your Command phase.') },
        aliases: { 'grand-strategist': 'necrons.strategist.grand-strategist' },
      },
      {},
      // A weapon ability is no core ability a unit could lack the VS Data type of.
      { 'weapon-ability:lethal-hits': summary('A Critical Hit automatically wounds the target.') },
    )
    const index = compiledGlobalSearchIndex(catalogue, null, summaries)
    expect(index.datasheets[0]?.fields.abilityDescriptions).toBeUndefined()
    for (const query of ['gain 1cp command phase', 'critical hit automatically wounds'])
      expect(
        (await searchEverything(query, { catalogue: null, catalogueIndex: index, rules: null, own: async () => null })).filter(
          (result) => result.group === 'Datasheets',
        ),
      ).toEqual([])
  })
  it('finds a datasheet by what a core ability VS Data types for its unit does, or one it prints that VS Data does not type yet', async () => {
    const unit = (id: string, name: string, profiles: ReturnType<typeof ability>[]) => ({
      id,
      name,
      type: 'model' as const,
      costs: points(60),
      profiles,
    })
    // The Overlord's BSData sheet prints no Leader, but VS Data types one; the Lord prints Leader, which VS Data does not
    // type for it yet (vs-data#274).
    const catalogue = withVsData(
      shelfOf({
        name: 'Necrons',
        selectionEntries: [
          unit('overlord', 'Overlord', [ability('overlord-presence', 'Imperious Presence', fixtureToken('Printed words of Presence.'))]),
          unit('lord', 'Lord', [ability('lord-leader', 'Leader', fixtureToken('Printed words of the Lord Leader.'))]),
          unit('cryptek', 'Cryptek', [ability('cryptek-arcana', 'Arcana', fixtureToken('Printed words of Arcana.'))]),
        ],
      }),
      {
        overlord: { id: 'necrons.overlord', name: 'Overlord', coreAbilities: [{ ability: 'leader' }] },
        lord: { id: 'necrons.lord', name: 'Lord', coreAbilities: [] },
        cryptek: { id: 'necrons.cryptek', name: 'Cryptek', coreAbilities: [{ ability: 'deep-strike' }] },
      },
    )
    const summaries = releaseOf(
      {},
      {},
      {
        'core-ability:leader': summary('At Muster Armies, this unit can pick a Bodyguard unit to attach to.'),
        'core-ability:deep-strike': summary('This unit can be set up in Reserves.'),
      },
    )
    const index = compiledGlobalSearchIndex(catalogue, null, summaries)
    const datasheets = async (query: string) =>
      (await searchEverything(query, { catalogue: null, catalogueIndex: index, rules: null, own: async () => null }))
        .filter((result) => result.group === 'Datasheets')
        .map(({ label, matchReasons }) => ({ label, matchReasons }))
    expect((await datasheets('bodyguard unit to attach')).toSorted((a, b) => a.label.localeCompare(b.label))).toEqual([
      { label: 'Lord', matchReasons: [{ kind: 'ability', value: 'Leader' }] },
      { label: 'Overlord', matchReasons: [{ kind: 'ability', value: 'Leader' }] },
    ])
    // A core ability it shows as a core rule's chip says nothing of the unit.
    expect(await datasheets('set up in reserves')).toEqual([])
  })
  it("reads a core ability from the unit's own VS Data record before the core rule VS Data types it under", async () => {
    // The Overlord's Leader is keyed to its own record, which names whom it joins; VS Data types Leader for it too.
    const catalogue = withVsData(
      shelfOf({
        name: 'Necrons',
        selectionEntries: [
          {
            id: 'overlord',
            name: 'Overlord',
            type: 'model',
            costs: points(60),
            profiles: [ability('overlord-leader', 'Leader', fixtureToken('Printed words of the Overlord Leader.'))],
          },
        ],
      }),
      { overlord: { id: 'necrons.overlord', name: 'Overlord', coreAbilities: [{ ability: 'leader' }] } },
      { 'overlord-leader': 'necrons.overlord.leader' },
    )
    const summaries = releaseOf(
      { abilities: { 'necrons.overlord.leader': summary('This model can be attached to Lychguard.') } },
      {},
      { 'core-ability:leader': summary('At Muster Armies, this unit can pick a Bodyguard unit to attach to.') },
    )
    const index = compiledGlobalSearchIndex(catalogue, null, summaries)
    const datasheets = async (query: string) =>
      (await searchEverything(query, { catalogue: null, catalogueIndex: index, rules: null, own: async () => null }))
        .filter((result) => result.group === 'Datasheets')
        .map(({ label }) => label)
    expect(await datasheets('attached to lychguard')).toEqual(['Overlord'])
    expect(await datasheets('bodyguard unit to attach')).toEqual([])
  })
  it('reads no effect from an ability VS Data has no summary for, whatever its source prints', async () => {
    const catalogue = shelfOf({
      name: 'Necrons',
      selectionEntries: [
        {
          id: 'strategist',
          name: 'Strategist',
          type: 'model',
          costs: points(100),
          profiles: [ability('grand-strategist', 'Grand Strategist', 'You gain 1 CP in your Command phase.')],
        },
      ],
    })
    const index = compiledGlobalSearchIndex(catalogue, null, releaseOf({}))
    const datasheets = async (query: string) =>
      (await searchEverything(query, { catalogue: null, catalogueIndex: index, rules: null, own: async () => null })).filter(
        (result) => result.group === 'Datasheets',
      )
    expect(index.datasheets[0]?.fields.abilityDescriptions).toBeUndefined()
    expect(await datasheets('gain 1cp command phase')).toEqual([])
    // Its name is still found.
    expect((await datasheets('grand strategist')).map(({ label }) => label)).toEqual(['Strategist'])
  })
  it('keeps what abilities and cards do out of the index a device downloads', async () => {
    const { catalogue, summaries } = keyedStrategist()
    const index = compiledGlobalSearchIndex(catalogue, null, summaries)
    expect(searchAll('gain 1cp command phase', index, null).map(({ label }) => label)).toContain('Strategist')
    const published = publishedSearchIndex(index)
    expect(JSON.stringify(published)).not.toContain('Command phase')
    expect(searchAll('gain 1cp command phase', published, null).filter((result) => result.group === 'Datasheets')).toEqual([])
    expect(searchAll('grand strategist', published, null).map(({ label }) => label)).toContain('Strategist')
  })
  it('answers alike from the compiled index and from the copy a prepared runtime stores', () => {
    const { catalogue, summaries } = keyedStrategist()
    const index = compiledGlobalSearchIndex(catalogue, null, summaries)
    expect(index.datasheets[0]?.fields.abilityDescriptions).toHaveLength(1)
    // A prepared runtime holds the index as JSON (`writeCatalogueRuntime`), so it must read back as the same index.
    const stored = JSON.parse(JSON.stringify(index)) as typeof index
    for (const query of ['gain 1cp command phase', 'strategist', 'necrons'])
      expect(searchAll(query, stored, null)).toEqual(searchAll(query, index, null))
  })
  it('finds a datasheet by structured metadata and explains the match', async () => {
    const catalogue = shelfOf({
      name: 'Necrons',
      categoryEntries: [{ id: 'cryptek', name: 'Cryptek' }],
      selectionEntries: [
        {
          id: 'technomancer',
          name: 'Technomancer',
          type: 'model',
          costs: points(85),
          categoryLinks: [
            { id: 'faction', targetId: 'necrons', name: 'Faction: Necrons' },
            { id: 'cryptek-link', targetId: 'cryptek', name: 'Cryptek' },
          ],
        },
      ],
    })

    const results = await searchEverything('cryptek', { catalogue, rules: null, own: async () => null })

    expect(results.filter((result) => result.group === 'Datasheets')).toEqual([
      expect.objectContaining({
        label: 'Technomancer',
        detail: 'Necrons',
        matchReasons: [{ kind: 'keyword', value: 'Cryptek' }],
      }),
    ])
  })

  it('shows a shared allied datasheet under its native faction once', async () => {
    const catalogue = shelfOf(
      {
        name: 'Adeptus Mechanicus',
        selectionEntries: [
          { id: 'skitarii', name: 'Skitarii', type: 'unit', costs: points(10), categoryLinks: categories('Faction: Adeptus Mechanicus') },
        ],
        catalogueLinks: [{ targetId: 'cat-1', importRootEntries: true }],
      },
      {
        name: 'Agents of the Imperium',
        selectionEntries: [
          {
            id: 'callidus',
            name: 'Callidus Assassin',
            type: 'model',
            costs: points(100),
            categoryLinks: categories('Faction: Agents of the Imperium'),
          },
        ],
      },
    )

    const results = await searchEverything('callidus', { catalogue, rules: null, own: async () => null })
    expect(results.filter((result) => result.group === 'Datasheets')).toEqual([
      expect.objectContaining({ label: 'Callidus Assassin', detail: 'Agents of the Imperium' }),
    ])
  })

  it('shows generic Adeptus Astartes datasheets under Space Marines once', async () => {
    const catalogue = shelfOf(
      {
        name: 'Space Marines',
        selectionEntries: [
          {
            id: 'chaplain',
            name: 'Chaplain in Terminator Armour',
            type: 'model',
            costs: points(75),
            categoryLinks: categories('Faction: Adeptus Astartes'),
          },
        ],
      },
      {
        name: 'Black Templars',
        selectionEntries: [
          {
            id: 'black-templars-chaplain',
            name: 'Chaplain in Terminator Armour',
            type: 'model',
            costs: points(75),
            categoryLinks: categories('Faction: Adeptus Astartes'),
          },
        ],
      },
      {
        name: 'Blood Angels',
        selectionEntries: [
          {
            id: 'blood-angels-chaplain',
            name: 'Chaplain in Terminator Armour',
            type: 'model',
            costs: points(75),
            categoryLinks: categories('Faction: Adeptus Astartes'),
          },
        ],
      },
    )

    const results = await searchEverything('chaplain in terminator', { catalogue, rules: null, own: async () => null })
    expect(results.filter((result) => result.group === 'Datasheets')).toEqual([
      expect.objectContaining({ label: 'Chaplain in Terminator Armour', detail: 'Space Marines' }),
    ])
  })

  it('shows generic Heretic Astartes datasheets under Chaos Space Marines once', async () => {
    const catalogue = shelfOf(
      {
        name: 'Chaos - Chaos Space Marines',
        selectionEntries: [
          {
            id: 'chaos-lord',
            name: 'Chaos Lord',
            type: 'model',
            costs: points(90),
            categoryLinks: categories('Faction: Heretic Astartes'),
          },
        ],
      },
      {
        name: 'Chaos - World Eaters',
        selectionEntries: [
          {
            id: 'world-eaters-chaos-lord',
            name: 'Chaos Lord',
            type: 'model',
            costs: points(90),
            categoryLinks: categories('Faction: Heretic Astartes'),
          },
        ],
      },
    )

    const results = await searchEverything('chaos lord', { catalogue, rules: null, own: async () => null })
    expect(results.filter((result) => result.group === 'Datasheets')).toEqual([
      expect.objectContaining({ label: 'Chaos Lord', detail: 'Chaos Space Marines' }),
    ])
  })

  it('offers a close datasheet match only when no direct datasheet match exists', async () => {
    const catalogue = shelfOf({
      name: 'Space Marines',
      selectionEntries: [
        { id: 'chaplain', name: 'Chaplain in Terminator Armour', type: 'model', costs: points(75) },
        { id: 'captain', name: 'Captain in Terminator Armour', type: 'model', costs: points(95) },
      ],
    })

    const typo = await searchEverything('terminator chaplin', { catalogue, rules: null, own: async () => null })
    expect(typo.filter((result) => result.group === 'Datasheets')).toEqual([
      expect.objectContaining({ label: 'Chaplain in Terminator Armour', fuzzy: true }),
    ])

    const direct = await searchEverything('chaplain', { catalogue, rules: null, own: async () => null })
    expect(direct.filter((result) => result.group === 'Datasheets')).toEqual([
      expect.objectContaining({ label: 'Chaplain in Terminator Armour' }),
    ])
    expect(direct.find((result) => result.group === 'Datasheets')?.fuzzy).toBeUndefined()
  })

  it('places each Detachment under its VS Data record’s faction, not the catalogue that imports it', async () => {
    const catalogue = shelfOf(
      {
        name: 'Space Marines',
        selectionEntries: [{ id: 'marine', name: 'Space Marine', type: 'unit', costs: points(20) }],
        sharedSelectionEntries: [
          {
            id: 'detachment-wrapper',
            name: 'Detachment',
            type: 'upgrade',
            selectionEntryGroups: [
              {
                id: 'detachment-choices',
                name: 'Detachment',
                selectionEntries: [
                  {
                    id: 'black-spear',
                    name: 'Black Spear Task Force',
                    type: 'upgrade',
                    rules: [{ id: 'masterful', name: 'Masterful Tactics', description: 'Printed words.' }],
                  },
                  { id: 'first-company', name: '1st Company Task Force', type: 'upgrade' },
                ],
              },
            ],
          },
        ],
      },
      {
        name: 'Deathwatch',
        selectionEntries: [{ id: 'watch-master', name: 'Watch Master', type: 'model', costs: points(95) }],
        catalogueLinks: [{ targetId: 'cat', importRootEntries: true }],
      },
      {
        name: 'Imperial Fists',
        selectionEntries: [{ id: 'fist-captain', name: 'Captain', type: 'model', costs: points(80) }],
        catalogueLinks: [{ targetId: 'cat', importRootEntries: true }],
      },
    )
    const rules = {
      factionKeys: new Map([
        ['space-marines', 'space-marines'],
        ['deathwatch', 'deathwatch'],
        ['imperial-fists', 'imperial-fists'],
      ]),
      detachmentReferences: new Map([
        [
          'space-marines',
          new Map([['1st-company-task-force', { enhancements: 0, upgrades: 0, stratagems: 0, points: null, dispositions: [] }]]),
        ],
        [
          'deathwatch',
          new Map([
            ['black-spear-task-force', { enhancements: 0, upgrades: 0, stratagems: 0, points: null, dispositions: [] }],
            ['1st-company-task-force', { enhancements: 0, upgrades: 0, stratagems: 0, points: null, dispositions: [] }],
          ]),
        ],
        [
          'imperial-fists',
          new Map([['1st-company-task-force', { enhancements: 0, upgrades: 0, stratagems: 0, points: null, dispositions: [] }]]),
        ],
      ]),
      byDetachment: new Map(),
      detachmentDetails: new Map(),
      factionNames: new Map(),
      factionIcons: new Map(),
      factionRuleCards: new Map(),
      dispositions: new Map(),
      missions: new Map(),
      primaries: [],
      secondaries: [],
      deployments: [],
      ruleDocuments: [],
      attribution: '',
    } as Partial<LoadedRules> as LoadedRules
    catalogue.factionContents.set('deathwatch', {
      name: 'Deathwatch',
      datasheets: new Set(),
      datasheetDetails: new Map(),
      detachments: new Set(['Black Spear Task Force']),
      enhancements: new Map(),
      armyRules: [],
      factionAbilityNames: new Set(),
      restrictions: [],
      restrictionLists: [],
    })
    // Each Detachment's VS Data record places it under its own faction's book, and Black Spear's lists its rows; the
    // catalogue's rule and the card's words list none.
    const blackSpear = 'deathwatch.black-spear'
    const vsRoster = vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: {
            'space-marines': record('Space Marines'),
            deathwatch: record('Deathwatch'),
            'imperial-fists': record('Imperial Fists'),
          },
          detachment: {
            'space-marines.1st-company': record('1st Company Task Force', { faction: 'space-marines' }),
            [blackSpear]: record('Black Spear Task Force', {
              faction: 'deathwatch',
              rules: [`${blackSpear}.masterful-tactics`],
              enhancements: [`${blackSpear}.superior-creation`, `${blackSpear}.veteran-training`],
              stratagems: [`${blackSpear}.unyielding-sentinels`],
            }),
          },
          enhancement: {
            [`${blackSpear}.superior-creation`]: record('Superior Creation', { detachment: blackSpear, type: 'model' }),
            [`${blackSpear}.veteran-training`]: record('Veteran Training (Upgrade)', { detachment: blackSpear, type: 'upgrade' }),
          },
        },
      },
      {
        books: { cat: 'space-marines', 'cat-1': 'deathwatch', 'cat-2': 'imperial-fists' },
        detachments: { 'black-spear': blackSpear, 'first-company': 'space-marines.1st-company' },
        units: {},
        enhancements: {},
      },
      null,
      () => undefined,
    )
    catalogue.vsRoster = {
      ...vsRoster,
      abilities: {
        records: { byId: {}, bySheet: {} },
        names: { [`${blackSpear}.masterful-tactics`]: 'Masterful Tactics', [`${blackSpear}.unyielding-sentinels`]: 'Unyielding Sentinels' },
      },
    }
    rules.detachmentDetails.set('deathwatch', new Map())
    rules.detachmentDetails.get('deathwatch')!.set('black-spear-task-force', {
      id: 'black-spear',
      name: 'Black Spear Task Force',
      points: null,
      dispositions: [],
      rules: [],
      // No summary: its printed words say nothing to search.
      upgrades: [{ name: 'Veteran Training', points: 10, description: 'Re-roll Advance rolls for the bearer.' }],
      enhancements: [
        {
          name: 'Superior Creation',
          points: 25,
          description: 'Printed words.',
          eligibility: null,
          vsDataId: 'deathwatch.black-spear.superior-creation',
        },
      ],
      stratagems: [
        {
          id: 'deathwatch.black-spear.unyielding-sentinels',
          name: 'Unyielding Sentinels',
          cp: 1,
          type: null,
          phases: [],
          turn: null,
        },
      ],
    })
    const summaries = releaseOf({
      abilities: {
        'deathwatch.black-spear.masterful-tactics': summary('You gain 1 CP in your Command phase.'),
        'deathwatch.black-spear.superior-creation': summary('The bearer can declare a charge even if it Advanced this turn.'),
        'deathwatch.black-spear.unyielding-sentinels': summary(
          'Each time a model is destroyed, that model can fight before it is removed.',
        ),
      },
    })

    for (const query of ['superior creation', 'unyielding sentinels', 'veteran training']) {
      const matches = await searchEverything(query, {
        catalogue: null,
        catalogueIndex: compiledGlobalSearchIndex(catalogue, rules, summaries),
        rules,
        own: async () => null,
      })
      expect(matches.filter((result) => result.group === 'Detachments').map((result) => result.href)).toEqual([
        '/factions/deathwatch/detachments/black-spear-task-force',
      ])
    }

    for (const [query, kind, value] of [
      ['masterful tactics', 'detachment rule', 'Masterful Tactics'],
      ['gain 1cp', 'detachment rule', 'Masterful Tactics'],
      ['advance and charge', 'enhancement', 'Superior Creation'],
      ['fight on death', 'stratagem', 'Unyielding Sentinels'],
    ]) {
      const matches = await searchEverything(query!, { catalogue, rules, summaries, own: async () => null })
      expect(matches.filter((result) => result.group === 'Detachments')).toEqual([
        expect.objectContaining({ label: 'Black Spear Task Force', matchReasons: [{ kind, value }] }),
      ])
    }
    for (const query of ['gain 2cp', 'advance fight death', 'printed words', 're-roll advance rolls']) {
      expect(
        (await searchEverything(query, { catalogue, rules, summaries, own: async () => null })).filter(
          (result) => result.group === 'Detachments',
        ),
      ).toEqual([])
    }

    const results = await searchEverything('black spear', { catalogue, rules, own: async () => null })
    expect(results.filter((result) => result.group === 'Detachments')).toEqual([
      expect.objectContaining({
        label: 'Black Spear Task Force',
        detail: 'Deathwatch',
        href: '/factions/deathwatch/detachments/black-spear-task-force',
      }),
    ])

    const shared = await searchEverything('1st company', { catalogue, rules, own: async () => null })
    expect(shared.filter((result) => result.group === 'Detachments')).toEqual([
      expect.objectContaining({ label: '1st Company Task Force', detail: 'Space Marines' }),
    ])
  })
})

describe('global rules search', () => {
  const ruleDocuments: RuleDocument[] = [
    {
      id: 'core-rules-document',
      slug: 'core-rules',
      title: 'Core Rules',
      sections: [
        {
          id: 'section-moving',
          slug: 'moving',
          title: '03. Moving',
          entries: [
            { id: 'entry', code: '03.01', anchor: '03.01', formerAnchors: [], title: 'Moving Units', clarifications: [], cost: null },
          ],
        },
      ],
    },
  ]
  const rules = {
    ruleDocuments,
    missions: new Map(),
    primaries: [],
    secondaries: [],
    deployments: [],
    attribution: '',
  } as Partial<LoadedRules> as LoadedRules

  it('finds a rule by name and links to where it is printed', async () => {
    const results = await searchEverything('moving units', { catalogue: null, rules, own: async () => null })
    expect(results.filter((result) => result.group === 'Rules')).toEqual([
      expect.objectContaining({ label: 'Moving Units', detail: '03.01 · Core Rules', href: '/rules/core-rules/moving#03.01' }),
    ])
  })

  it('finds a rule by the number another rule quotes it as', async () => {
    const results = await searchEverything('03.01', { catalogue: null, rules, own: async () => null })
    expect(results.filter((result) => result.group === 'Rules').map((result) => result.label)).toEqual(['Moving Units'])
  })

  it('searches compiled rules without loading the rules source', async () => {
    const catalogueIndex = {
      factions: [],
      detachments: [],
      datasheets: [],
      missions: [],
      rules: [
        {
          search: '03.01 moving units',
          result: {
            id: 'rule:core-rules:03.01',
            group: 'Rules' as const,
            label: 'Moving Units',
            detail: '03.01 · Core Rules',
            href: '/rules/core-rules/moving#03.01',
          },
        },
      ],
    }
    const results = await searchEverything('moving units', { catalogue: null, catalogueIndex, rules: null, own: async () => null })
    expect(results.map((result) => result.id)).toEqual(['rule:core-rules:03.01'])
  })
})

describe('global mission search', () => {
  it('finds a force disposition by name and links to its page', async () => {
    const rules = {
      missions: new Map(),
      primaries: [],
      secondaries: [],
      deployments: [],
      dispositionDetails: [{ id: 'take-and-hold', name: 'Take and Hold', text: null }],
      ruleDocuments: [],
      attribution: '',
    } as Partial<LoadedRules> as LoadedRules
    const results = await searchEverything('take and', { catalogue: null, rules, own: async () => null })
    expect(results.filter((result) => result.group === 'Missions')).toEqual([
      expect.objectContaining({ label: 'Take and Hold', detail: 'Force disposition', href: '/force-dispositions/take-and-hold' }),
    ])
  })
})

it('scopes catalogue search without contaminating the complete cached index', () => {
  const loaded = shelfOf(
    { id: 'first', name: 'First', selectionEntries: [{ id: 'one', name: 'One', type: 'unit' }] },
    { id: 'second', name: 'Second', selectionEntries: [{ id: 'two', name: 'Two', type: 'unit' }] },
  )
  compiledGlobalSearchIndex(loaded, null, null, new Set(['second']))
  expect(compiledGlobalSearchIndex(loaded, null).factions.map(({ result }) => result.label)).toEqual(['First', 'Second'])
})

it('searches only the requested factions', () => {
  const loaded = shelfOf(
    { id: 'first', name: 'First', selectionEntries: [{ id: 'one', name: 'One', type: 'unit' }] },
    { id: 'second', name: 'Second', selectionEntries: [{ id: 'two', name: 'Two', type: 'unit' }] },
  )
  expect(compiledGlobalSearchIndex(loaded, null, null, new Set(['second'])).factions.map(({ result }) => result.label)).toEqual(['Second'])
})

// Once BSData is gone a rules version's books hold no datasheet tree: search reads each book's units from VS Data.
describe('a rules version read from VS Data alone', () => {
  const shieldOfTheChapter = `${intercessorSquad.unit}.shield-of-the-chapter`
  const vsOnly = () => {
    const loaded = vsOnlyLoaded({
      definitions: {
        unit: {
          [intercessorSquad.unit]: record('Intercessor Squad', {
            faction: spaceMarines.faction,
            abilities: [shieldOfTheChapter],
            coreAbilities: [],
            factionKeywords: ['ADEPTUS ASTARTES'],
            keywords: ['BATTLELINE', 'EXPLOSIVES', 'IMPERIUM', 'INFANTRY', 'TACTICUS', 'ADEPTUS ASTARTES', 'INTERCESSOR SQUAD'],
            limits: [
              { battleSize: 'incursion', perRoster: 4 },
              { battleSize: 'strike-force', perRoster: 6 },
              { battleSize: 'onslaught', perRoster: 6 },
            ],
            sizes: [5, 10],
          }),
        },
      },
    })
    const names = { [shieldOfTheChapter]: 'Shield of the Chapter' }
    return vsOnlyCatalogue({ ...loaded, vsRoster: { ...loaded.vsRoster!, abilities: { records: { byId: {}, bySheet: {} }, names } } })
  }
  const summaries = releaseOf({ abilities: { [shieldOfTheChapter]: summary('Each time this unit is hit, subtract 1 from the Damage.') } })
  const datasheets = (query: string) =>
    searchAll(query, compiledGlobalSearchIndex(vsOnly(), null, summaries), null)
      .filter((result) => result.group === 'Datasheets')
      .map(({ id, label, matchReasons }) => ({ id, label, matchReasons }))
  const squad = { id: `datasheet:${spaceMarines.catalogueId}:${intercessorSquad.entryId}`, label: 'Intercessor Squad' }

  it('finds a datasheet by its VS Data name, under the entry ID a saved list holds it by', () => {
    expect(datasheets('intercessor squad')).toEqual([squad])
  })

  it('finds a datasheet by its VS Data keywords and the wargear it can take', () => {
    expect(datasheets('tacticus')).toEqual([{ ...squad, matchReasons: [{ kind: 'keyword', value: 'Tacticus' }] }])
    expect(datasheets('thunder hammer')).toEqual([expect.objectContaining(squad)])
  })

  it('finds a datasheet by what its ability does, by the VS Data summary of the record its unit links', () => {
    expect(datasheets('subtract 1 from the damage')).toEqual([
      { ...squad, matchReasons: [{ kind: 'ability', value: 'Shield of the Chapter' }] },
    ])
  })

  it('links each datasheet the compiled catalogue prints at its page, a unit only VS Data defines included', () => {
    // A unit no frozen map names, which lists hold by its VS Data ID (`vs:`), and which has its own page.
    const bunker = 'space-marines.storm-bunker'
    const loaded = vsOnlyCatalogue(
      vsOnlyLoaded({
        definitions: {
          unit: {
            [bunker]: record('Storm Bunker', {
              faction: spaceMarines.faction,
              coreAbilities: [],
              factionKeywords: ['ADEPTUS ASTARTES'],
              keywords: ['FORTIFICATION', 'IMPERIUM', 'ADEPTUS ASTARTES', 'STORM BUNKER'],
              sizes: [1],
            }),
          },
          model: { [`${bunker}.bunker`]: record('Storm Bunker', { unit: bunker, min: 1, max: 1, wargear: {} }) },
        },
        factions: [
          {
            id: spaceMarines.faction,
            detachments: [],
            units: [{ id: bunker, name: 'Storm Bunker', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 90 }] }] }],
          },
        ],
      }),
    )
    const pages = compileCanonicalCatalogue(loaded, { summaries: 'summaries-revision' }).datasheets.map((sheet) => ({
      id: `datasheet:${sheet.catalogueId}:${sheet.id}`,
      slug: sheet.slug,
    }))
    const linked = compiledGlobalSearchIndex(loaded, null, null).datasheets.map(({ result }) => ({
      id: result.id,
      slug: result.href.split('/').at(-1),
    }))
    expect(pages).toHaveLength(2)
    expect(linked.toSorted((left, right) => left.id.localeCompare(right.id))).toEqual(
      pages.toSorted((left, right) => left.id.localeCompare(right.id)),
    )
  })

  describe('beside a chapter book that also offers the unit', () => {
    // The Ultramarines book, which frozen saved lists show offering the codex's Intercessor Squad under the same entry ID.
    const ultramarines = '4029-9237-e8db-af55'
    const books = (factionKeywords: readonly string[]) => {
      const loaded = vsOnlyLoaded({
        definitions: {
          faction: { ultramarines: record('Ultramarines', { parent: spaceMarines.faction }) },
          unit: {
            [intercessorSquad.unit]: record('Intercessor Squad', {
              faction: spaceMarines.faction,
              coreAbilities: [],
              factionKeywords,
              keywords: ['BATTLELINE', 'INFANTRY', ...factionKeywords, 'INTERCESSOR SQUAD'],
              limits: [{ battleSize: 'strike-force', perRoster: 6 }],
              sizes: [5, 10],
            }),
          },
        },
      })
      return searchAll('intercessor squad', compiledGlobalSearchIndex(vsOnlyCatalogue(loaded), null, null), null)
        .filter((result) => result.group === 'Datasheets')
        .map((result) => result.id)
        .toSorted()
    }
    const listed = (catalogueId: string) => `datasheet:${catalogueId}:${intercessorSquad.entryId}`

    it('lists a unit whose Faction keywords name two books, one by the rules’ spelling, in each', () => {
      expect(books(['ADEPTUS ASTARTES', 'ULTRAMARINES'])).toEqual([listed(ultramarines), listed(spaceMarines.catalogueId)].toSorted())
    })

    it('lists a unit whose Faction keywords name one book twice in that book alone', () => {
      expect(books(['ADEPTUS ASTARTES', 'SPACE MARINES'])).toEqual([listed(spaceMarines.catalogueId)])
    })
  })
})
