import { describe, expect, it } from 'vitest'
import { ruleSummaryFinder, servedRuleSummary } from './referenceSummaries'
import type { CanonicalCatalogue } from '../contracts/catalogue'
import type { ReferenceDocument } from '../contracts/reference'
import type { RuleSummary } from '../contracts/rules'
import { vsRosterData } from '../shared/vsDataLegality'
import type { ReferenceCorpus } from './referenceCorpus'
import { finishReferenceSearch, rankReferencePart, searchReference } from './referenceSearch'
import { fixtureToken, points, shelfOf } from './catalogue.fixtures'
import { compiledGlobalSearchIndex } from './globalSearch'
import type { VsDataSummaries } from './vsDataSummaries'

const documents: ReferenceDocument[] = [
  {
    id: 'rule:core:movement',
    kind: 'rule',
    title: 'Move Units',
    faction: null,
    url: '/rules/core/movement#move',
    sections: [{ id: 'move', title: 'Move Units', text: 'A model cannot move across enemy models.', url: '/rules/core/movement#move' }],
    revisions: { datacards: 'rules-revision' },
    attribution: ['Rules source'],
  },
  {
    id: 'detachment:marines:vanguard',
    kind: 'detachment',
    title: 'Vanguard Spearhead',
    faction: 'Space Marines',
    url: '/factions/space-marines/detachments/vanguard',
    sections: [
      {
        id: 'enhancement-ghostweave-cloak',
        title: 'Ghostweave Cloak',
        text: 'The bearer has the Stealth ability.',
        url: '/factions/space-marines/detachments/vanguard#enhancement-ghostweave-cloak',
      },
    ],
    revisions: { rules: 'rules-revision' },
    attribution: ['Rules source'],
  },
  {
    id: 'datasheet:marines:scouts',
    kind: 'datasheet',
    title: 'Scout Squad',
    faction: 'Space Marines',
    url: '/factions/space-marines/datasheets/scouts',
    sections: [
      {
        id: 'ability-infiltrators',
        title: 'Infiltrators',
        text: 'This unit can be set up anywhere on the battlefield more than 9 inches away.',
        url: '/factions/space-marines/datasheets/scouts#ability-infiltrators',
      },
    ],
    revisions: { definitions: 'definitions-revision' },
    attribution: ['Catalogue source'],
  },
]
const catalogue: CanonicalCatalogue = {
  format: 'praetorium.canonical-catalogue.v1',
  compilerVersion: 1,
  revisions: { definitions: 'definitions-revision' },
  datasheets: [],
  detachments: [],
  ruleDocuments: [],
  issues: [],
}

const corpus: ReferenceCorpus = {
  catalogue,
  documents,
  byId: new Map(documents.map((document) => [document.id, document])),
  revision: 'snapshot',
  summaries: ruleSummaryFinder(null),
}

// A rule's section says its numbers alone, or nothing where its words are withheld, so its excerpt is VS Data's summary.
it("excerpts a rule's VS Data summary where its section says only its points or nothing", () => {
  const rule = (detachment: string, title: string, text: string, said: string): ReferenceDocument => {
    const url = `/factions/tyranids/detachments/${detachment}`
    return {
      id: `detachment:tyranids:${detachment}`,
      kind: 'detachment',
      title: detachment,
      faction: 'Tyranids',
      url,
      sections: [
        {
          id: 'enhancement',
          title,
          text,
          url: `${url}#enhancement`,
          ruleSummary: servedRuleSummary({ blocks: [{ paragraph: [{ text: said }] }], questions: [] }),
        },
      ],
      revisions: { rules: 'rules-revision' },
      attribution: ['Rules source'],
    }
  }
  const pages = [
    rule('crusher-stampede', 'Ominous Presence', '15 points', 'Once per battle, the bearer may re-roll a Fear test.'),
    rule('unending-swarm', 'Synaptic Tyrant', '', 'Friendly units within 9 inches are in Synapse Range.'),
  ]
  const summarized: ReferenceCorpus = { ...corpus, documents: pages, byId: new Map(pages.map((page) => [page.id, page])) }
  const excerptOf = (query: string) => searchReference(summarized, { query }).results[0]?.excerpt
  expect(excerptOf('Ominous Presence')).toBe('Once per battle, the bearer may re-roll a Fear test.')
  expect(excerptOf('Synaptic Tyrant')).toBe('Friendly units within 9 inches are in Synapse Range.')
})

it('finds prose and returns its addressable source excerpt', () => {
  expect(searchReference(corpus, { query: 'set up anywhere battlefield' }).results[0]).toMatchObject({
    id: 'datasheet:marines:scouts',
    section: { id: 'ability-infiltrators' },
    excerpt: expect.stringContaining('set up anywhere'),
  })
})

it('ranks an exact section name ahead of a prose mention', () => {
  expect(searchReference(corpus, { query: 'Ghostweave Cloak' }).results[0]?.id).toBe('detachment:marines:vanguard')
})

it('applies kind and faction filters without crossing content boundaries', () => {
  expect(searchReference(corpus, { query: 'ability', kinds: ['datasheet'], faction: 'Space Marines' }).results[0]?.kind).toBe('datasheet')
  expect(searchReference(corpus, { query: 'ability', kinds: ['detachment'], faction: 'Space Marines' }).results[0]?.kind).toBe('detachment')
})

it('finds a stable document id at its canonical section', () => {
  expect(searchReference(corpus, { query: 'rule:core:movement' }).results[0]).toMatchObject({
    id: 'rule:core:movement',
    section: { id: 'move' },
  })
})

it('matches a one-character typo in a title', () => {
  expect(searchReference(corpus, { query: 'move unitz' }).results[0]?.id).toBe('rule:core:movement')
})

it('matches plural variants', () => {
  expect(searchReference(corpus, { query: 'scout squads' }).results[0]?.id).toBe('datasheet:marines:scouts')
})

it('keeps identical prose inside the requested faction', () => {
  const mirrored = {
    ...documents[2]!,
    id: 'datasheet:chaos:scouts',
    faction: 'Chaos Space Marines',
    url: '/factions/chaos/datasheets/scouts',
  }
  const isolated = { ...corpus, documents: [...documents, mirrored] }

  expect(searchReference(isolated, { query: 'set up anywhere', faction: 'Chaos Space Marines' }).results[0]?.id).toBe(
    'datasheet:chaos:scouts',
  )
})

describe('a faction kept in several rules versions', () => {
  const copy = (catalogueId: string, faction: string) => ({ ...documents[2]!, id: `datasheet:${catalogueId}:scouts`, faction })
  const versioned = [copy('archive~marines', 'Marines · MFM 1.5 · Archived'), copy('mfm~marines', 'Marines · MFM 1.6')]
  const versions = {
    ...corpus,
    catalogue: { ...catalogue, datasheets: versioned.map(({ faction }, at) => ({ catalogueId: `${at}`, faction })) },
    documents: versioned,
  } as unknown as ReferenceCorpus

  it('filters by its plain name to its current rules', () => {
    expect(searchReference(versions, { query: 'scouts', faction: 'Marines' }).results.map((result) => result.faction)).toEqual([
      'Marines · MFM 1.6',
    ])
  })

  it('ranks current rules ahead of an equally relevant archived copy', () => {
    expect(searchReference(versions, { query: 'scouts' }).results[0]?.faction).toBe('Marines · MFM 1.6')
  })
})

it('paginates ranked results without repeating them', () => {
  const first = searchReference(corpus, { query: 'unit', limit: 1 })
  const second = searchReference(corpus, { query: 'unit', limit: 1, cursor: first.nextCursor! })

  expect(first.nextCursor).not.toBeNull()
  expect(second.results[0]?.id).not.toBe(first.results[0]?.id)
  expect(second.nextCursor).toBeNull()
})

it('keeps global ranking and pagination when documents are searched in shards', () => {
  const input = { query: 'unit', limit: 1 }
  const parts = documents.flatMap((document) => rankReferencePart({ ...corpus, documents: [document] }, input))
  const first = finishReferenceSearch(input, catalogue.revisions, parts)
  const second = finishReferenceSearch({ ...input, cursor: first.nextCursor! }, catalogue.revisions, parts)
  expect([first, second]).toEqual([searchReference(corpus, input), searchReference(corpus, { ...input, cursor: first.nextCursor! })])
})

it('filters mission setup records by pack and rules by document', () => {
  const scopedDocuments: ReferenceDocument[] = [
    {
      id: 'mission:secondary:secure-sites',
      kind: 'mission',
      title: 'Secure Sites',
      faction: null,
      url: '/missions/alpha/secondaries/secure-sites',
      sections: [{ id: 'secondary', title: 'Secure Sites', text: 'Control objective markers.', url: '/missions/alpha' }],
      revisions: {},
      attribution: [],
    },
    {
      id: 'terrain:layout-a',
      kind: 'terrain',
      title: 'Layout A',
      faction: null,
      url: '/missions/alpha/matchups/aggressive/defensive#terrain-layout-a',
      sections: [{ id: 'terrain', title: 'Layout A', text: 'Objective marker layout.', url: '/missions/alpha' }],
      revisions: {},
      attribution: [],
    },
    {
      id: 'mission:beta:hold-ground',
      kind: 'mission',
      title: 'Hold Ground',
      faction: null,
      url: '/missions/beta/matchups/aggressive/defensive#mission-hold-ground',
      sections: [{ id: 'mission', title: 'Hold Ground', text: 'Control objective markers.', url: '/missions/beta' }],
      revisions: {},
      attribution: [],
    },
    documents[0]!,
  ]
  const scoped = { ...corpus, documents: scopedDocuments }

  expect(
    searchReference(scoped, { query: 'objective', pack: 'alpha' })
      .results.map((result) => result.id)
      .toSorted(),
  ).toEqual(['mission:secondary:secure-sites', 'terrain:layout-a'])
  expect(searchReference(scoped, { query: 'move units', document: 'core' }).results[0]?.id).toBe('rule:core:movement')
  expect(searchReference(scoped, { query: 'move units', document: 'other' }).results).toEqual([])
})

it('scores a repeated normalized term once', () => {
  const repeated = Array.from({ length: 40 }, () => 'alpha').join(' ')
  const repeatedDocuments: ReferenceDocument[] = [
    {
      id: 'rule:core:heading',
      kind: 'rule',
      title: 'Heading match',
      faction: null,
      url: '/rules/core/heading',
      sections: [{ id: 'heading', title: repeated, text: 'alpha', url: '/rules/core/heading#heading' }],
      revisions: {},
      attribution: [],
    },
    {
      id: 'rule:core:title',
      kind: 'rule',
      title: 'Alpha',
      faction: null,
      url: '/rules/core/title',
      sections: [{ id: 'title', title: 'Other', text: 'alpha', url: '/rules/core/title#title' }],
      revisions: {},
      attribution: [],
    },
  ]

  expect(searchReference({ ...corpus, documents: repeatedDocuments }, { query: repeated, limit: 1 }).results[0]?.id).toBe(
    'rule:core:heading',
  )
})

describe('a section found by what its VS Data summary says', () => {
  const summarised: ReferenceDocument = {
    id: 'datasheet:marines:captain',
    kind: 'datasheet',
    title: 'Captain',
    faction: 'Space Marines',
    url: '/factions/space-marines/datasheets/captain',
    sections: [
      { id: 'summary', title: 'Summary', text: 'Captain.', url: '/factions/space-marines/datasheets/captain' },
      {
        id: 'ability-rites-of-battle',
        title: 'Rites of Battle',
        text: 'Rites of Battle.',
        url: '/factions/space-marines/datasheets/captain#ability-rites-of-battle',
        ruleSummary: { text: 'Once per battle round, one Stratagem used on this unit costs **0CP**.' },
      },
    ],
    revisions: { definitions: 'definitions-revision' },
    attribution: ['Catalogue source'],
  }
  const withSummary: ReferenceCorpus = {
    ...corpus,
    documents: [...documents, summarised],
    byId: new Map([...documents, summarised].map((document) => [document.id, document])),
  }

  it('finds it without the catalogue index, at the section the summary belongs to', () => {
    expect(searchReference(withSummary, { query: 'stratagem used on this unit costs 0cp' }).results[0]).toMatchObject({
      id: 'datasheet:marines:captain',
      section: { id: 'ability-rites-of-battle', ruleSummary: { text: expect.stringContaining('0CP') } },
    })
  })

  // A word or two appears in thousands of summaries, and matching them crowded core rules off the first page.
  it.each(['stratagem', 'battle round'])('does not find it by a word or two only its summary says: %s', (query) => {
    expect(searchReference(withSummary, { query }).results.map((result) => result.id)).not.toContain('datasheet:marines:captain')
  })
})

describe('a record found by what its ability says', () => {
  const index = {
    factions: [],
    detachments: [],
    missions: [],
    rules: [],
    datasheets: [
      {
        targetId: 'scouts',
        allied: false,
        name: 'Scout Squad',
        fields: {
          name: 'Scout Squad',
          keywords: [],
          abilities: ['Infiltrators'],
          abilityDescriptions: [{ name: 'Infiltrators', description: 'An objective marker remains under your control.' }],
          weapons: [],
          weaponKeywords: [],
          wargear: [],
        },
        result: {
          id: 'datasheet:marines:scouts',
          group: 'Datasheets' as const,
          label: 'Scout Squad',
          detail: 'Space Marines',
          href: '/factions/space-marines/datasheets/scouts',
        },
      },
    ],
  }
  const found = () => searchReference(corpus, { query: 'remains under your control' }, index).results[0]

  it("points at the ability's section", () => expect(found()?.section.id).toBe('ability-infiltrators'))
  it('names the ability without its words', () => expect(found()?.excerpt).not.toContain('remains'))
})

describe("a record found by its ability's VS Data summary", () => {
  const summary = (text: string): RuleSummary => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })
  const oath = {
    wounds: summary('Re-roll wound rolls against the chosen target.'),
    hits: summary('Re-roll hit rolls against the chosen target.'),
  }
  const sergeant = (id: string, profile: string) => ({
    id,
    name: 'Veteran Sergeant',
    type: 'model' as const,
    costs: points(20),
    profiles: [
      {
        id: profile,
        name: 'Battle Oath',
        typeName: 'Abilities',
        characteristics: [{ name: 'Description', $text: fixtureToken(`Printed words of ${profile}.`) }],
      },
    ],
  })
  const shelf = shelfOf(
    { name: 'Space Marines', selectionEntries: [sergeant('sergeant', 'oath-marines')] },
    { name: 'Dark Angels', selectionEntries: [sergeant('sergeant-angels', 'oath-angels')] },
  )
  // Each book's same-named ability is keyed to its own unit's VS Data record.
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {},
    },
    { books: {}, detachments: {}, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  const byId = { 'oath-marines': 'ability:marines-sergeant.battle-oath', 'oath-angels': 'ability:angels-sergeant.battle-oath' }
  const loaded = { ...shelf, vsRoster: { ...vsRoster, abilities: { records: { byId, bySheet: {} }, names: {} } } }
  const summaries = {
    holderOf: () => null,
    editionOfFile: () => null,
    unitsIn: () => ({
      units: {},
      abilities: { 'marines-sergeant.battle-oath': oath.hits, 'angels-sergeant.battle-oath': oath.wounds },
      aliases: {},
    }),
    summariesByKey: () => ({}),
    recordsIn: () => null,
    abilities: () => ({}),
    coreRules: () => ({}),
    summariesIn: () => ({ records: {}, texts: {}, entries: {} }),
  } as Partial<VsDataSummaries> as VsDataSummaries
  const index = compiledGlobalSearchIndex(loaded, null, summaries)
  // Each datasheet's reference page, at the address search links it by, its ability's section carrying the same summary.
  const pages: ReferenceDocument[] = index.datasheets.map(({ result }) => ({
    id: result.id,
    kind: 'datasheet',
    title: result.label,
    faction: result.detail,
    url: result.href,
    sections: [
      {
        id: 'ability-battle-oath',
        title: 'Battle Oath',
        text: 'Battle Oath.',
        url: `${result.href}#ability-battle-oath`,
        ruleSummary: servedRuleSummary(result.detail === 'Dark Angels' ? oath.wounds : oath.hits),
      },
    ],
    revisions: { definitions: 'definitions-revision' },
    attribution: ['Catalogue source'],
  }))
  const summarized: ReferenceCorpus = { ...corpus, documents: pages, byId: new Map(pages.map((page) => [page.id, page])) }
  const angels = pages.find((page) => page.faction === 'Dark Angels')!

  it("points at the ability's section of the book whose record says it, with that summary", () => {
    const { results } = searchReference(summarized, { query: 're-roll wound rolls' }, index)
    expect(results.map(({ id, faction, url, section }) => ({ id, faction, url, section: section.url }))).toEqual([
      { id: angels.id, faction: 'Dark Angels', url: angels.url, section: `${angels.url}#ability-battle-oath` },
    ])
    expect(results[0]?.section.ruleSummary?.text).toBe('Re-roll wound rolls against the chosen target.')
  })
  it('keeps to the faction and kinds asked for', () => {
    expect(searchReference(summarized, { query: 're-roll wound rolls', faction: 'Space Marines' }, index).results).toEqual([])
    expect(searchReference(summarized, { query: 're-roll wound rolls', kinds: ['detachment'] }, index).results).toEqual([])
  })
})
