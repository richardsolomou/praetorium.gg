import { expect, it } from 'vitest'
import type { CanonicalCatalogue, CanonicalDatasheet } from '../contracts/catalogue'
import { bookOf, points, shelfOf } from './catalogue.fixtures'
import { ruleSummaryFinder } from './referenceSummaries'
import type { ReferenceCorpus } from './referenceCorpus'
import { missionMatchup, referenceRecord, referenceUnits, referenceFaction } from './referenceService'
import type { LoadedRules } from '../shared/rules'
import { spaceMarines, intercessorSquad, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

it('returns roster-planning facts for a whole detachment in one read', () => {
  const loaded = bookOf({
    selectionEntries: [
      { id: 'captain', name: 'Captain', type: 'unit', costs: points(80) },
      { id: 'squad', name: 'Test Squad', type: 'unit', costs: points(90) },
      { id: 'ancient', name: 'Ancient', type: 'unit', costs: points(50) },
    ],
  })
  const sheet = {
    id: 'captain',
    slug: 'captain',
    referenceRoute: { catalogueId: 'test-faction', slug: 'captain' },
    catalogueId: 'cat',
    faction: 'Test Faction',
    keywords: ['Character', 'Infantry'],
    composition: ['1 Captain'],
    costs: [{ models: '1 model', cost: '80 pts', keyword: null, faction: null, detachment: null }],
    attachments: [{ kind: 'leader', name: 'Test Squad', entryId: 'squad', route: null }],
    leaders: [],
    supporters: [{ kind: 'support', name: 'Ancient', entryId: 'ancient', route: null }],
  } as unknown as CanonicalDatasheet
  const detachment = {
    catalogueId: 'cat',
    faction: 'Test Faction',
    factionSlug: 'test-faction',
    id: 'vanguard',
    slug: 'vanguard',
    name: 'Vanguard',
    points: null,
    dispositions: ['Aggressive'],
    rules: [{ name: 'Forward Positions', description: 'Units may deploy forward.' }],
    enhancements: [],
    upgrades: [],
    stratagems: [],
    keywordRules: [],
    attribution: 'Community data',
  }
  const catalogue: CanonicalCatalogue = {
    format: 'praetorium.canonical-catalogue.v1',
    compilerVersion: 1,
    revisions: { definitions: 'definitions' },
    datasheets: [sheet, { ...sheet, catalogueId: 'preview~cat', faction: 'Test Faction · Preview', composition: ['Preview composition'] }],
    detachments: [detachment],
    ruleDocuments: [],
    issues: [],
  }
  const document = {
    id: 'datasheet:test-faction:captain',
    kind: 'datasheet' as const,
    title: 'Captain',
    faction: 'Test Faction',
    url: '/factions/test-faction/datasheets/captain',
    sections: [],
    revisions: {},
    attribution: [],
  }
  const corpus: ReferenceCorpus = {
    catalogue,
    documents: [document],
    byId: new Map([[document.id, document]]),
    revision: 'snapshot',
    summaries: ruleSummaryFinder(null),
  }

  expect(referenceUnits(corpus, loaded, 'test-faction', { battleSize: 1_000, detachment: 'vanguard' })).toMatchObject({
    faction: { id: 'cat', slug: 'test-faction', name: 'Test Faction' },
    battleSize: 1_000,
    detachment: { name: 'Vanguard', rules: [{ name: 'Forward Positions' }] },
    units: expect.arrayContaining([
      expect.objectContaining({
        name: 'Captain',
        points: 80,
        keywords: ['Character', 'Infantry'],
        composition: ['1 Captain'],
        costs: [{ models: '1 model', cost: '80 pts' }],
        canLead: ['Test Squad'],
        canSupport: [],
        canBeLedBy: [],
        canBeSupportedBy: ['Ancient'],
        referenceId: 'datasheet:test-faction:captain',
        url: '/factions/test-faction/datasheets/captain',
      }),
    ]),
  })
})

const lordsCorpus = (): ReferenceCorpus => ({
  catalogue: {
    format: 'praetorium.canonical-catalogue.v1',
    compilerVersion: 1,
    revisions: {},
    datasheets: [
      { id: 'overlord', catalogueId: 'cat', faction: 'Necrons', keywords: [], attachments: [], leaders: [], supporters: [] },
      {
        id: 'immortals',
        catalogueId: 'cat',
        faction: 'Necrons',
        keywords: [],
        attachments: [],
        leaders: [
          { kind: 'leader', name: 'Overlord', entryId: 'overlord', route: null },
          { kind: 'leader', name: 'Lord [Legends]', entryId: 'lord', route: null },
        ],
        supporters: [],
      },
    ],
    detachments: [],
    ruleDocuments: [],
    issues: [],
  } as unknown as CanonicalCatalogue,
  documents: [],
  byId: new Map(),
  revision: 'snapshot',
  summaries: ruleSummaryFinder(null),
})

const lords = bookOf({
  selectionEntries: [
    { id: 'overlord', name: 'Overlord', type: 'unit', costs: points(85) },
    { id: 'lord', name: 'Lord [Legends]', type: 'unit', costs: points(65) },
    { id: 'immortals', name: 'Immortals', type: 'unit', costs: points(65) },
  ],
})

it('leaves Legends datasheets out of a planning list unless asked for them', () => {
  expect(referenceUnits(lordsCorpus(), lords, 'cat')?.units.map((unit) => unit.name)).toEqual(['Immortals', 'Overlord'])
})

it('states the cap Crucible datasheets share wherever it lists one', () => {
  const crucibles = bookOf({
    selectionEntries: [
      { id: 'overlord', name: 'Overlord', type: 'unit', costs: points(85) },
      { id: 'champion', name: 'Champion [Crucible]', type: 'unit', costs: points(60) },
    ],
  })
  expect(referenceUnits(lordsCorpus(), crucibles, 'cat')?.crucibleUnitLimit).toBeNull()
  expect(referenceUnits(lordsCorpus(), crucibles, 'cat', { nonMatchedPlay: true })).toMatchObject({
    crucibleUnitLimit: 3,
    units: expect.arrayContaining([expect.objectContaining({ name: 'Champion [Crucible]', nonMatchedPlay: 'crucible' })]),
  })
  expect(referenceUnits(lordsCorpus(), crucibles, 'cat', { nonMatchedPlay: true, query: 'overlord' })).toMatchObject({
    crucibleUnitLimit: null,
    units: [expect.objectContaining({ name: 'Overlord' })],
  })
})

it('names only the leaders a matched play list can take', () => {
  expect(referenceUnits(lordsCorpus(), lords, 'cat')?.units.find((unit) => unit.name === 'Immortals')?.canBeLedBy).toEqual(['Overlord'])
})

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })

/** A one-model unit of `faction` a release defines and prices at 60 points, as `vsOnlyLoaded` takes it. */
const pricedUnit = (id: string, name: string, faction: string, keywords: string[]) => ({
  definitions: {
    unit: { [id]: record(name, { faction, coreAbilities: [], factionKeywords: [keywords.at(-1)!], keywords, sizes: [1] }) },
    model: { [`${id}.model`]: record(name, { unit: id, min: 1, max: 1, wargear: {} }) },
  },
  factions: [{ id: faction, detachments: [], units: [{ id, name, tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 60 }] }] }] }],
})

const chaplain = 'space-marines.reliquary-chaplain'
const reliquaryChaplain = pricedUnit(chaplain, 'Reliquary Chaplain', spaceMarines.faction, ['INFANTRY', 'CHARACTER', 'ADEPTUS ASTARTES'])

/** The reference corpus of a Space Marines book that files the Intercessor Squad's page, and `copies` filed elsewhere. */
const spaceMarinesCorpus = (...copies: object[]) =>
  ({
    ...lordsCorpus(),
    catalogue: {
      ...lordsCorpus().catalogue,
      datasheets: [
        {
          id: intercessorSquad.entryId,
          catalogueId: spaceMarines.catalogueId,
          faction: 'Space Marines',
          keywords: [],
          attachments: [],
          leaders: [],
          supporters: [],
        },
        ...copies,
      ],
    },
  }) as unknown as ReferenceCorpus

// A unit only VS Data defines (`vs:<unit>`) has no catalogue datasheet, so a planning list reads its facts from its
// VS Data record rather than listing it bare.
it('lists a unit only VS Data defines with its keywords, composition and points', () => {
  const loaded = vsOnlyCatalogue(vsOnlyLoaded(reliquaryChaplain))
  expect(referenceUnits(spaceMarinesCorpus(), loaded, spaceMarines.catalogueId, { query: 'reliquary' })?.units).toMatchObject([
    {
      id: `vs:${chaplain}`,
      keywords: ['CHARACTER', 'Faction: ADEPTUS ASTARTES', 'INFANTRY'],
      composition: ['1 × Reliquary Chaplain'],
      costs: [{ models: '1', cost: '60' }],
      url: null,
      referenceId: null,
    },
  ])
})

// With no BSData books, the book's attachment index is VS Data's alone, each host named as the list names its unit.
it('reads who leads a unit from VS Data alone when no BSData book holds it', () => {
  const loaded = vsOnlyCatalogue(
    vsOnlyLoaded({
      ...reliquaryChaplain,
      definitions: {
        ...reliquaryChaplain.definitions,
        attachment: { [chaplain]: record('Reliquary Chaplain', { unit: chaplain, leads: [intercessorSquad.unit] }) },
      },
    }),
  )
  const units = referenceUnits(spaceMarinesCorpus(), loaded, spaceMarines.catalogueId)?.units
  const named = (name: string) => units?.find((unit) => unit.name === name)
  expect({
    chaplainLeads: named('Reliquary Chaplain')?.canLead,
    squadLedBy: named('Intercessor Squad')?.canBeLedBy,
  }).toEqual({ chaplainLeads: ['Intercessor Squad'], squadLedBy: ['Reliquary Chaplain'] })
})

// With no BSData books, no catalogue says which book owns an ally's datasheet; its VS Data faction's book does.
it("cites an ally's page under the book of its VS Data faction when no BSData book defines it", () => {
  const callidus = { entryId: '8d21-12d5-3726-38c8', unit: 'imperial-agents.callidus-assassin' }
  const agentsBook = 'b00-cd86-4b4c-97ba'
  const custodesBook = '1f19-6509-d906-ca10'
  const assassin = pricedUnit(callidus.unit, 'Callidus Assassin', 'imperial-agents', ['INFANTRY', 'CHARACTER', 'IMPERIAL AGENTS'])
  const loaded = vsOnlyCatalogue(
    vsOnlyLoaded({
      ...assassin,
      definitions: {
        ...assassin.definitions,
        faction: {
          [spaceMarines.faction]: record('Adeptus Astartes', { allies: [{ units: [callidus.unit] }] }),
          'imperial-agents': record('Imperial Agents'),
        },
      },
    }),
  )
  const copy = (catalogueId: string, route: string) => ({
    id: callidus.entryId,
    slug: 'callidus-assassin',
    catalogueId,
    faction: route,
    referenceRoute: { catalogueId: route, slug: 'callidus-assassin' },
    keywords: [],
    attachments: [],
    leaders: [],
    supporters: [],
  })
  const corpus = spaceMarinesCorpus(copy(custodesBook, 'custodes'), copy(agentsBook, 'agents'))
  const current = new Set([spaceMarines.catalogueId, agentsBook, custodesBook])
  expect(
    referenceUnits(corpus, loaded, spaceMarines.catalogueId, {}, current)?.units.find((unit) => unit.name === 'Callidus Assassin')
      ?.referenceId,
  ).toBe('datasheet:agents:callidus-assassin')
})

it('narrows a planning list to the units a query names', () => {
  expect(referenceUnits(lordsCorpus(), lords, 'cat', { query: 'lord', nonMatchedPlay: true })?.units.map((unit) => unit.name)).toEqual([
    'Lord [Legends]',
    'Overlord',
  ])
})

it('lists the units a mistyped query is close to when none contain it', () => {
  expect(referenceUnits(lordsCorpus(), lords, 'cat', { query: 'Imortals' })?.units.map((unit) => unit.name)).toEqual(['Immortals'])
})

it('rejects a detachment outside the requested faction', () => {
  const loaded = bookOf({ selectionEntries: [] })
  const catalogue = {
    format: 'praetorium.canonical-catalogue.v1',
    compilerVersion: 1,
    revisions: {},
    datasheets: [],
    detachments: [],
    ruleDocuments: [],
    issues: [],
  } as CanonicalCatalogue
  const corpus: ReferenceCorpus = { catalogue, documents: [], byId: new Map(), revision: 'snapshot', summaries: ruleSummaryFinder(null) }

  expect(referenceUnits(corpus, loaded, 'cat', { detachment: 'missing' })).toBeNull()
})

function chapterWithCodexDetachment() {
  const loaded = shelfOf(
    {
      selectionEntries: [{ id: 'intercessors', name: 'Intercessors', type: 'unit' }],
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            { id: 'choices', name: 'Detachment', selectionEntries: [{ id: 'gladius', name: 'Gladius Task Force', type: 'upgrade' }] },
          ],
        },
      ],
    },
    {
      selectionEntries: [{ id: 'templar', name: 'Templar', type: 'unit' }],
      catalogueLinks: [{ targetId: 'cat', importRootEntries: true }],
    },
  )
  const catalogue = {
    format: 'praetorium.canonical-catalogue.v1',
    compilerVersion: 1,
    revisions: {},
    datasheets: [
      {
        id: 'templar',
        slug: 'templar',
        catalogueId: 'cat-1',
        faction: 'Chapter',
        referenceRoute: { catalogueId: 'chapter', slug: 'templar' },
        attachments: [],
        leaders: [],
        supporters: [],
      },
      ...['old~cat', 'current~cat'].map((catalogueId) => ({
        id: 'intercessors',
        slug: 'intercessors',
        catalogueId,
        faction: 'Codex',
        referenceRoute: { catalogueId, slug: 'intercessors' },
        attachments: [],
        leaders: [],
        supporters: [],
      })),
    ],
    detachments: ['old~cat', 'current~cat'].map((catalogueId) => ({
      catalogueId,
      faction: 'Codex',
      factionSlug: 'codex',
      id: 'gladius',
      slug: 'gladius-task-force',
      name: 'Gladius Task Force',
      points: catalogueId === 'old~cat' ? 2 : 1,
      dispositions: ['Take and Hold'],
      rules: [{ name: 'Combat Doctrines', description: null }],
      enhancements: [{ name: 'Artificer Armour', points: 10, description: null }],
      upgrades: [],
      stratagems: [],
      keywordRules: [],
    })),
    ruleDocuments: [],
    issues: [],
  } as unknown as CanonicalCatalogue
  const corpus: ReferenceCorpus = { catalogue, documents: [], byId: new Map(), revision: 'snapshot', summaries: ruleSummaryFinder(null) }
  return { corpus, loaded, current: new Set(['cat-1', 'current~cat']) }
}

it('plans a chapter with a detachment its codex holds', () => {
  const { corpus, loaded, current } = chapterWithCodexDetachment()
  const planned = referenceUnits(corpus, loaded, 'chapter', { detachment: 'Gladius Task Force' }, current)
  expect(planned?.detachment).toMatchObject({ id: 'gladius', catalogueId: 'current~cat' })
  expect(planned?.units.find((unit) => unit.name === 'Intercessors')?.referenceId).toBe('datasheet:current~cat:intercessors')
})

it("surveys a chapter's detachments, including its codex's current one, when none is chosen", () => {
  const { corpus, loaded, current } = chapterWithCodexDetachment()
  expect(referenceUnits(corpus, loaded, 'chapter', {}, current)?.detachments).toEqual([
    {
      name: 'Gladius Task Force',
      points: 1,
      dispositions: ['Take and Hold'],
      rules: ['Combat Doctrines'],
      // A null ruleSummary leaves the published answer (`withRuleSummaries`).
      enhancements: [{ name: 'Artificer Armour', points: 10, ruleSummary: null }],
      referenceId: 'detachment:codex:gladius-task-force',
    },
  ])
})

it("cites an allied unit's page under the faction that owns it, not another faction's copy", () => {
  const loaded = shelfOf(
    { catalogueLinks: [{ targetId: 'cat-1', importRootEntries: true }] },
    { selectionEntries: [{ id: 'assassin', name: 'Assassin', type: 'unit' }] },
  )
  const sheet = (catalogueId: string, route: string) => ({
    id: 'assassin',
    slug: 'assassin',
    catalogueId,
    faction: route,
    referenceRoute: { catalogueId: route, slug: 'assassin' },
    attachments: [],
    leaders: [],
    supporters: [],
  })
  const catalogue = {
    datasheets: [{ ...sheet('cat', 'army'), id: 'trooper' }, sheet('cat-1', 'agents'), sheet('mfm~cat-2', 'marines')],
    detachments: [],
    revisions: {},
  } as unknown as CanonicalCatalogue
  const corpus: ReferenceCorpus = { catalogue, documents: [], byId: new Map(), revision: 'snapshot', summaries: ruleSummaryFinder(null) }

  expect(
    referenceUnits(corpus, loaded, 'army', {}, new Set(['cat', 'cat-1', 'mfm~cat-2']))?.units.find((unit) => unit.name === 'Assassin')
      ?.referenceId,
  ).toBe('datasheet:agents:assassin')
})

it.each([
  ['Faction: Knights', 'datasheet:knights:armiger'],
  ['Faction: Titans', null],
])('breaks a tie between copies of a library unit by its %s keyword, else leaves it uncited', (keyword, referenceId) => {
  const library = { catalogueLinks: [{ targetId: 'cat-3', importRootEntries: true }] }
  const loaded = shelfOf(
    { name: 'Imperium - Army', ...library },
    { name: 'Imperium - Knights', ...library },
    { name: 'Imperium - Marines', ...library },
    {
      name: 'Library - Titans',
      selectionEntries: [
        { id: 'armiger', name: 'Armiger', type: 'unit', categoryLinks: [{ id: 'faction', targetId: 'faction', name: keyword }] },
      ],
    },
  )
  const sheet = (catalogueId: string, route: string) => ({
    id: 'armiger',
    slug: 'armiger',
    catalogueId,
    faction: route,
    referenceRoute: { catalogueId: route, slug: 'armiger' },
    attachments: [],
    leaders: [],
    supporters: [],
  })
  const catalogue = {
    datasheets: [{ ...sheet('cat', 'army'), id: 'trooper' }, sheet('cat-1', 'knights'), sheet('cat-2', 'marines')],
    detachments: [],
    revisions: {},
  } as unknown as CanonicalCatalogue
  const corpus: ReferenceCorpus = { catalogue, documents: [], byId: new Map(), revision: 'snapshot', summaries: ruleSummaryFinder(null) }

  expect(
    referenceUnits(corpus, loaded, 'cat', {}, new Set(['cat', 'cat-1', 'cat-2']))?.units.find((unit) => unit.name === 'Armiger')
      ?.referenceId,
  ).toBe(referenceId)
})

const missionCatalogue = {
  format: 'praetorium.canonical-catalogue.v1',
  compilerVersion: 1,
  revisions: {},
  datasheets: [],
  detachments: [],
  ruleDocuments: [],
  issues: [],
} as CanonicalCatalogue
const missionDocuments = [
  {
    id: 'mission:pack:mission',
    kind: 'mission' as const,
    title: 'Mission',
    faction: null,
    url: '/missions/pack/matchups/one/two',
    sections: [],
    revisions: {},
    attribution: [],
  },
  {
    id: 'terrain:layout',
    kind: 'terrain' as const,
    title: 'Layout',
    faction: null,
    url: '/missions/pack/matchups/one/two#terrain-layout',
    sections: [],
    revisions: {},
    attribution: [],
  },
  {
    id: 'deployment:deployment',
    kind: 'deployment' as const,
    title: 'Deployment',
    faction: null,
    url: '/missions/pack/matchups/one/two#deployment-deployment',
    sections: [],
    revisions: {},
    attribution: [],
  },
]
const missionCorpus: ReferenceCorpus = {
  catalogue: missionCatalogue,
  documents: missionDocuments,
  byId: new Map(missionDocuments.map((document) => [document.id, document])),
  revision: 'snapshot',
  summaries: ruleSummaryFinder(null),
}
const missionRules = {
  attribution: 'Community data',
  dispositions: new Map([
    ['one', 'One'],
    ['two', 'Two'],
  ]),
  dispositionDetails: [
    { id: 'one', name: 'One', text: null },
    { id: 'two', name: 'Two', text: null },
  ],
  missions: new Map([
    [
      'pack|one|two',
      {
        id: 'mission',
        name: 'Mission',
        roundCap: null,
        gameCap: null,
        secondaryRoundCap: null,
        secondaryGameCap: null,
        source: 'Pack',
        packId: 'pack',
        deploymentIds: [],
      },
    ],
    [
      'pack|two|one',
      {
        id: 'counter',
        name: 'Counter',
        roundCap: null,
        gameCap: null,
        secondaryRoundCap: null,
        secondaryGameCap: null,
        source: 'Pack',
        packId: 'pack',
        deploymentIds: [],
      },
    ],
  ]),
  primaries: [],
  secondaries: [],
  missionTwists: new Map(),
  fixedSecondaryCaps: new Map(),
  deployments: [{ id: 'deployment', name: 'Deployment', description: null, zones: [], attackerTerritory: null, objectives: [] }],
  terrainLayouts: [
    {
      id: 'layout',
      name: 'Layout',
      description: null,
      matchupId: 'two-vs-one',
      variant: 1,
      deploymentId: 'deployment',
      pieces: [],
      geometry: null,
    },
  ],
} as unknown as LoadedRules

it('connects a primary mission to its terrain and deployment records', () => {
  expect(referenceRecord(missionCorpus, missionRules, 'mission:pack:mission')).toMatchObject({
    data: {
      setups: [
        {
          you: { id: 'one' },
          opponent: { id: 'two' },
          terrain: [{ id: 'layout', referenceId: 'terrain:layout' }],
          deployments: [{ id: 'deployment', referenceId: 'deployment:deployment' }],
        },
      ],
    },
  })
})

it('resolves a matchup by name to both sides’ missions and the terrain they play on', () => {
  expect(missionMatchup(missionCorpus, missionRules, { pack: 'Pack', yourDisposition: 'one', opponentDisposition: 'Two' })).toMatchObject({
    matchup: {
      url: '/missions/pack/matchups/one/two',
      you: { mission: { name: 'Mission', url: '/missions/pack/matchups/one/two#mission-mission' } },
      opponent: { mission: { name: 'Counter', url: '/missions/pack/matchups/one/two#mission-counter' } },
      terrain: [{ id: 'layout' }],
      deployments: [{ id: 'deployment' }],
    },
  })
})

it('uses the current pack when none is named', () => {
  expect(missionMatchup(missionCorpus, missionRules, { yourDisposition: 'one', opponentDisposition: 'two' })).toMatchObject({
    matchup: { url: '/missions/pack/matchups/one/two' },
  })
})

it.each([
  ['o', 'o could be more than one force disposition: One (one), Two (two).'],
  ['three', 'No force disposition is named three. Use one of: One (one), Two (two).'],
])('refuses the disposition %s with the options it could mean', (value, error) => {
  expect(missionMatchup(missionCorpus, missionRules, { pack: 'pack', yourDisposition: value, opponentDisposition: 'two' })).toEqual({
    error,
  })
})

it('resolves a disposition written with an ampersand', () => {
  const rules = {
    ...missionRules,
    dispositionDetails: [{ id: 'one', name: 'Take and Hold', text: null }, missionRules.dispositionDetails[1]!],
  }
  expect(missionMatchup(missionCorpus, rules, { yourDisposition: 'Take & Hold', opponentDisposition: 'two' })).toMatchObject({
    matchup: { url: '/missions/pack/matchups/one/two' },
  })
})

it('resolves an ordinary faction name to current rules even when an archive is listed first', () => {
  const catalogue = {
    datasheets: [
      {
        catalogueId: 'archive~book',
        faction: 'Marines · MFM 1.4 · Archived',
        referenceRoute: { catalogueId: 'archive~book', slug: 'unit' },
      },
      { catalogueId: 'current~book', faction: 'Marines · MFM 1.5', referenceRoute: { catalogueId: 'current~book', slug: 'unit' } },
    ],
    detachments: [],
  } as unknown as CanonicalCatalogue
  expect(referenceFaction({ catalogue } as ReferenceCorpus, 'marines')?.id).toBe('current~book')
})

it.each(['Tau Empire', "T'au Empire"])('resolves %s to the faction however its apostrophe is typed', (name) => {
  const catalogue = {
    datasheets: [{ catalogueId: 'tau', faction: 'T’au Empire', referenceRoute: { catalogueId: 'tau-empire', slug: 'unit' } }],
    detachments: [],
  } as unknown as CanonicalCatalogue
  expect(referenceFaction({ catalogue } as ReferenceCorpus, name)?.id).toBe('tau')
})

it.each(['Asuryani', 'asuryani', 'aeldari'])('resolves the VS Data faction name %s to the faction that plays it', (name) => {
  const catalogue = {
    datasheets: [{ catalogueId: 'craftworlds', faction: 'Aeldari', referenceRoute: { catalogueId: 'aeldari', slug: 'unit' } }],
    detachments: [],
  } as unknown as CanonicalCatalogue
  const factions = [{ id: 'mfm~craftworlds', vsFaction: { id: 'aeldari', name: 'Asuryani' } }] as unknown as ReferenceCorpus['factions']
  expect(referenceFaction({ catalogue, factions } as ReferenceCorpus, name)?.id).toBe('craftworlds')
})

it('reads a datasheet record from an id its slug has since moved from', () => {
  const sheet = {
    id: 'd7e1-13bb-2177-b6bc',
    slug: 'watch-master',
    catalogueId: 'cat',
    name: 'Watch Master',
    abilities: [],
    keywordRules: [],
  } as unknown as CanonicalDatasheet
  const catalogue = { datasheets: [sheet], detachments: [] } as unknown as CanonicalCatalogue
  const document = {
    id: 'datasheet:cat:watch-master',
    kind: 'datasheet' as const,
    title: 'Watch Master',
    faction: 'Deathwatch',
    url: '/factions/deathwatch/datasheets/watch-master',
    sections: [],
    revisions: {},
    attribution: [],
  }
  const corpus: ReferenceCorpus = {
    catalogue,
    documents: [document],
    byId: new Map([[document.id, document]]),
    revision: 'snapshot',
    summaries: ruleSummaryFinder(null),
  }

  expect(referenceRecord(corpus, null, 'datasheet:cat:watch-master-d7e1-13b')?.document.id).toBe('datasheet:cat:watch-master')
})

it('reads a datasheet record by the page another faction files it under', () => {
  const sheet = {
    id: 'captain-entry',
    slug: 'captain-captain-',
    catalogueId: 'chapter',
    name: 'Captain',
    referenceRoute: { catalogueId: 'space-marines', slug: 'captain' },
    abilities: [],
    keywordRules: [],
  } as unknown as CanonicalDatasheet
  const catalogue = { datasheets: [sheet], detachments: [] } as unknown as CanonicalCatalogue
  const document = {
    id: 'datasheet:space-marines:captain',
    kind: 'datasheet' as const,
    title: 'Captain',
    faction: 'Space Marines',
    url: '/factions/space-marines/datasheets/captain',
    sections: [],
    revisions: {},
    attribution: [],
  }
  const corpus: ReferenceCorpus = {
    catalogue,
    documents: [document],
    byId: new Map([[document.id, document]]),
    revision: 'snapshot',
    summaries: ruleSummaryFinder(null),
  }

  expect(referenceRecord(corpus, null, 'datasheet:space-marines:captain')?.document.id).toBe('datasheet:space-marines:captain')
})
