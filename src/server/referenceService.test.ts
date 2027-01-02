import { expect, it } from 'vitest'
import type { CanonicalCatalogue, CanonicalDatasheet } from '../contracts/catalogue'
import { bookOf } from './catalogue.fixtures'
import { ruleSummaryFinder } from './referenceSummaries'
import type { ReferenceCorpus } from './referenceCorpus'
import { missionMatchup, referenceRecord, referenceUnits, referenceFaction } from './referenceService'
import type { LoadedRules } from '../shared/rules'
import { editionCatalogueId } from '../core/catalogueEdition'
import { intercessorSquad, pricedUnit, spaceMarines, VS_ONLY_RULES_VERSION, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'
import { record } from '../core/vsRecord.fixtures'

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

/** A one-model unit of `faction` a release defines and prices at 60 points, as `vsOnlyLoaded` takes it. */
const pricedRecords = (id: string, name: string, faction: string, keywords: string[]) => ({
  definitions: {
    unit: { [id]: record(name, { faction, coreAbilities: [], factionKeywords: [keywords.at(-1)!], keywords, sizes: [1] }) },
    model: { [`${id}.model`]: record(name, { unit: id, min: 1, max: 1, wargear: {} }) },
  },
  factions: [{ id: faction, detachments: [], units: [pricedUnit(id, name, 1, 60)] }],
})

const chaplain = 'space-marines.reliquary-chaplain'
const reliquaryChaplain = pricedRecords(chaplain, 'Reliquary Chaplain', spaceMarines.faction, ['INFANTRY', 'CHARACTER', 'ADEPTUS ASTARTES'])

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

it('lists the units whose names are close to a misspelt query', () => {
  const loaded = vsOnlyCatalogue(vsOnlyLoaded(reliquaryChaplain))
  const listed = (query: string) => referenceUnits(spaceMarinesCorpus(), loaded, spaceMarines.catalogueId, { query })?.units
  expect(listed('relicuary chaplin')?.map((unit) => unit.name)).toEqual(['Reliquary Chaplain'])
})

// With no BSData books, who leads whom comes from VS Data alone, each host named as the list names its unit.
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
  const assassin = pricedRecords(callidus.unit, 'Callidus Assassin', 'imperial-agents', ['INFANTRY', 'CHARACTER', 'IMPERIAL AGENTS'])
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

// The current rules serve Space Marines under a rules version's ID and the Titans under their book's own, and every army
// lists an allied Reaver Titan by another entry ID than that book does.
it("cites an ally's page in a current book of plain ID, whatever entry ID that book lists it by", () => {
  const reaver = { allied: '3d92-c50-b2c2-1635', own: 'e20a-8101-443d-6ae8', unit: 'titan-legions.reaver-titan' }
  const titans = 'bdc0-c0d-72d7-87e2'
  const titan = pricedRecords(reaver.unit, 'Reaver Titan', 'titan-legions', ['VEHICLE', 'ADEPTUS TITANICUS'])
  const loaded = vsOnlyCatalogue(
    vsOnlyLoaded({
      ...titan,
      definitions: {
        ...titan.definitions,
        faction: {
          [spaceMarines.faction]: record('Adeptus Astartes', { allies: [{ units: [reaver.unit] }] }),
          'titan-legions': record('Adeptus Titanicus'),
        },
      },
    }),
  )
  const marines = editionCatalogueId(VS_ONLY_RULES_VERSION, spaceMarines.catalogueId)
  const served = {
    ...loaded,
    factions: loaded.factions.map((book) => (book.id === spaceMarines.catalogueId ? { ...book, id: marines } : book)),
  }
  const page = (id: string, catalogueId: string, faction: string, slug: string) => ({
    id,
    slug,
    catalogueId,
    faction,
    referenceRoute: { catalogueId: faction, slug },
    keywords: [],
    attachments: [],
    leaders: [],
    supporters: [],
  })
  const corpus = spaceMarinesCorpus(
    page(intercessorSquad.entryId, marines, 'marines', 'intercessor-squad'),
    page(reaver.own, titans, 'titans', 'reaver-titan'),
  )
  const cited = referenceUnits(corpus, served, marines, { nonMatchedPlay: true }, new Set([marines, titans]))
  expect(cited?.units.find((unit) => unit.name === 'Reaver Titan')?.referenceId).toBe('datasheet:titans:reaver-titan')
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

it('finds a detachment typed with a straight apostrophe where its name has a curly one', () => {
  const loaded = bookOf({ selectionEntries: [] })
  const brood = {
    catalogueId: 'cat',
    faction: 'Aeldari',
    factionSlug: 'aeldari',
    id: 'brood-id',
    slug: 'serpents-brood',
    name: 'Serpent’s Brood',
    points: null,
    dispositions: [],
    rules: [],
    enhancements: [],
    upgrades: [],
    stratagems: [],
    keywordRules: [],
    attribution: 'Community data',
  }
  const catalogue = { ...lordsCorpus().catalogue, datasheets: [], detachments: [brood] } as CanonicalCatalogue
  const corpus: ReferenceCorpus = { catalogue, documents: [], byId: new Map(), revision: 'snapshot', summaries: ruleSummaryFinder(null) }

  expect(referenceUnits(corpus, loaded, 'cat', { detachment: "Serpent's Brood" })?.detachment?.name).toBe('Serpent’s Brood')
  expect(referenceUnits(corpus, loaded, 'cat', { detachment: 'Serpent Host' })).toBeNull()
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

// Wolf Guard Headtakers: one unit the book prints two pages for, under two entry IDs that share its name.
it('reads the record a book lists a unit by at the plain name its two pages share, and none where two units share it', () => {
  const faction = { id: '94bb-3284-ee14-57a1', slug: 'space-wolves', displayName: 'Space Wolves' }
  const [listed, copy] = ['28f3-a24d-0739-681c', '3e0e-a813-a6ff-e8e9']
  const page = (id: string, slug: string, name: string) => ({
    sheet: {
      id,
      slug,
      catalogueId: faction.id,
      name,
      referenceRoute: { catalogueId: faction.slug, slug },
      abilities: [],
      keywordRules: [],
    },
    document: {
      id: `datasheet:${faction.slug}:${slug}`,
      kind: 'datasheet' as const,
      title: name,
      faction: faction.displayName,
      url: `/factions/${faction.slug}/datasheets/${slug}`,
      sections: [],
      revisions: {},
      attribution: [],
    },
  })
  const pages = [
    page(copy, 'wolf-guard-headtakers-3e0e-a81', 'Wolf Guard Headtakers'),
    page(listed, 'wolf-guard-headtakers-28f3-a24', 'Wolf Guard Headtakers'),
    page('a1a1-0000-0000-0001', 'wolf-lord-a1a1-000', 'Wolf Lord'),
    page('b2b2-0000-0000-0002', 'wolf-lord-b2b2-000', 'Wolf Lord'),
  ]
  const corpus = {
    catalogue: { datasheets: pages.map(({ sheet }) => sheet), detachments: [] },
    documents: pages.map(({ document }) => document),
    byId: new Map(pages.map(({ document }) => [document.id, document])),
    revision: 'snapshot',
    summaries: ruleSummaryFinder(null),
    factions: [{ ...faction, listedAs: { [copy]: listed } }],
  } as unknown as ReferenceCorpus
  const opened = (slug: string) => referenceRecord(corpus, null, `datasheet:space-wolves:${slug}`)?.document.id ?? null

  expect(['wolf-guard-headtakers', 'wolf-guard-headtakers-28f3-a24', 'wolf-guard-headtakers-3e0e-a81', 'wolf-lord'].map(opened)).toEqual([
    'datasheet:space-wolves:wolf-guard-headtakers-28f3-a24',
    'datasheet:space-wolves:wolf-guard-headtakers-28f3-a24',
    'datasheet:space-wolves:wolf-guard-headtakers-3e0e-a81',
    null,
  ])
})
