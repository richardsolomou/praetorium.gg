import { describe, expect, it } from 'vitest'
import { fixtureToken, points, shelfOf } from './catalogue.fixtures'
import { compileCanonicalCatalogue } from './canonicalCatalogue'
import { compiledGlobalSearchIndex, searchEverything } from './globalSearch'
import type { LoadedRules } from '../shared/rules'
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

const ability = (id: string, name: string, text: string) => ({
  id,
  name,
  typeName: 'Abilities',
  characteristics: [{ name: 'Description', $text: text }],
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
