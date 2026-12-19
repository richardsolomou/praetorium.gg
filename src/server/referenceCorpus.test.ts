import { expect, it } from 'vitest'
import type { CanonicalCatalogue } from '../contracts/catalogue'
import {
  referenceCorpusCooperatively,
  referenceCorpusFor,
  referenceDocument,
  referenceDocumentMarkdown,
  summariesUnder,
} from './referenceCorpus'
import type { ReferenceDocument } from '../contracts/reference'
import type { LoadedRules } from '../shared/rules'
import { bookOf, card, withCards } from './catalogue.fixtures'
import { compileCanonicalCatalogue } from './canonicalCatalogue'
import { VS_DATA_ATTRIBUTION } from '../shared/vsData'
import { KOTC_MATCHUP_ID } from '../contracts/terrain'
import { missionMatchup, referenceRecord } from './referenceService'
import { missionMatchupSchema } from './referenceSchemas'
import type { VsDataSummaries } from './vsDataSummaries'
import { searchReference } from './referenceSearch'

/** A faction whose detachments offer no force disposition. */
const noDetachments = { icon: null, referenceDetachmentIds: [], detachments: [] }

function canonical(revision: string, text: string): CanonicalCatalogue {
  return {
    format: 'praetorium.canonical-catalogue.v1',
    compilerVersion: 1,
    revisions: { battlemaster: revision, datacards: revision, summaries: revision },
    datasheets: [],
    detachments: [],
    ruleDocuments: [
      {
        id: 'core',
        slug: 'core',
        title: 'Core Rules',
        sections: [
          {
            id: 'movement',
            slug: 'movement',
            title: 'Movement',
            entries: [
              {
                id: 'move',
                code: '1.1',
                anchor: '1.1',
                formerAnchors: ['move-uuid'],
                title: text,
                clarifications: [],
                cost: null,
              },
            ],
          },
        ],
        provenance: { summaries: { revision } },
      },
    ],
    issues: [],
  }
}

it.each([{ edition: null }, { edition: { id: 'previous', slug: 'codex-2026-10-13', name: 'Codex', status: 'released' as const } }])(
  'publishes version-free datasheet URLs whatever the rules version (%o)',
  ({ edition }) => {
    const loaded = bookOf({ name: 'Example Army', selectionEntries: [{ id: 'unit', name: 'Test Unit', type: 'unit' }] })
    loaded.factionContents.set('example-army', withCards('Example Army', new Map([['Test Unit', card()]])))
    const sources = {
      canonicalCatalogue: () => compileCanonicalCatalogue(loaded, { definitions: 'one' }),
      catalogue: () => loaded,
      rules: () => null,
      factions: [{ id: 'cat', slug: 'example-army', displayName: 'Example Army', edition, ...noDetachments }],
    }

    expect(referenceCorpusFor(sources)?.byId.get('datasheet:example-army:test-unit')?.url).toBe(
      '/factions/example-army/datasheets/test-unit',
    )
  },
)

// A chapter plays its parent's army rule by the parent's record: a search for the chapter finds the chapter's copy, and
// one naming no faction finds the rule once, as the parent's.
it("files each army rule under the factions playing it, and finds a parent's rule once where no faction is named", () => {
  const loaded = bookOf({ name: 'Example Army', selectionEntries: [{ id: 'unit', name: 'Test Unit', type: 'unit' }] })
  loaded.factionContents.set('example-army', withCards('Example Army', new Map([['Test Unit', card()]])))
  const compiled = compileCanonicalCatalogue(loaded, { definitions: 'one' })
  const sheet = compiled.datasheets[0]!
  const chapterSheet = {
    ...sheet,
    id: 'chapter-unit',
    slug: 'chapter-unit',
    catalogueId: 'chapter',
    faction: 'Example Chapter',
    referenceRoute: { catalogueId: 'example-chapter', slug: 'chapter-unit' },
  }
  const doctrines = { name: 'Battle Doctrines', description: '', vsDataId: 'example-army.battle-doctrines' }
  const corpus = referenceCorpusFor({
    canonicalCatalogue: () => ({ ...compiled, datasheets: [sheet, chapterSheet] }),
    catalogue: () => loaded,
    rules: () => null,
    factions: [
      {
        id: 'cat',
        slug: 'example-army',
        displayName: 'Example Army',
        vsFaction: { id: 'example-army', name: 'Example Army' },
        armyRules: [doctrines],
        ...noDetachments,
      },
      {
        id: 'chapter',
        slug: 'example-chapter',
        displayName: 'Example Chapter',
        vsFaction: { id: 'example-chapter', name: 'Example Chapter' },
        armyRules: [doctrines],
        ...noDetachments,
      },
    ],
  })!
  const found = (faction?: string) =>
    searchReference(corpus, { query: 'Battle Doctrines', kinds: ['rule'], ...(faction ? { faction } : {}) }).results.map((result) => [
      result.id,
      result.url,
    ])

  expect(found('Example Chapter')).toEqual([
    ['army-rule:example-chapter:battle-doctrines', '/factions/example-chapter#army-rule-battle-doctrines'],
  ])
  expect(found()).toEqual([['army-rule:example-army:battle-doctrines', '/factions/example-army#army-rule-battle-doctrines']])
})

it('invalidates cached citations when the faction route changes', () => {
  const loaded = bookOf({ name: 'Example Army', selectionEntries: [{ id: 'unit', name: 'Test Unit', type: 'unit' }] })
  loaded.factionContents.set('example-army', withCards('Example Army', new Map([['Test Unit', card()]])))
  const source = compileCanonicalCatalogue(loaded, { definitions: 'one' })
  const sources = {
    canonicalCatalogue: () => source,
    catalogue: () => loaded,
    rules: () => null,
    factions: [{ id: 'cat', slug: 'example-army', displayName: 'Example Army', ...noDetachments }],
  }
  const before = referenceCorpusFor(sources)!
  sources.factions = [{ ...sources.factions[0]!, displayName: 'Renamed Army' }]

  expect(referenceCorpusFor(sources)!.revision).not.toBe(before.revision)
})

it('rebuilds the corpus when the active snapshot is replaced', () => {
  let active = canonical('one', 'First snapshot.')
  const sources = { canonicalCatalogue: () => active, catalogue: () => null, rules: () => null }
  const before = referenceCorpusFor(sources)!
  active = canonical('two', 'Replacement snapshot.')
  const after = referenceCorpusFor(sources)!

  expect({ changed: after.revision !== before.revision, title: after.documents[0]?.title }).toEqual({
    changed: true,
    title: 'Replacement snapshot.',
  })
})

it('changes the corpus identity when projected content changes at the same source revisions', () => {
  const before = canonical('one', 'First projection.')
  const after = canonical('one', 'Replacement projection.')

  expect(referenceCorpusFor({ canonicalCatalogue: () => after, catalogue: () => null, rules: () => null })!.revision).not.toBe(
    referenceCorpusFor({ canonicalCatalogue: () => before, catalogue: () => null, rules: () => null })!.revision,
  )
})

it('includes a rule’s cost in its retrievable text', () => {
  const source = canonical('one', 'Rule.')
  source.ruleDocuments[0]!.sections[0]!.entries[0]!.cost = 2

  const document = referenceCorpusFor({ canonicalCatalogue: () => source, catalogue: () => null, rules: () => null })!.documents[0]!

  expect(document.sections[0]?.text).toBe('1.1\n2 CP')
})

// A `rule:` reference id made before VS Data outlined the documents may name its document by its Game Datacards id.
it('finds a rule by the Game Datacards id its document had', () => {
  const source = canonical('one', 'Move')
  const corpus = referenceCorpusFor({
    canonicalCatalogue: () => ({
      ...source,
      ruleDocuments: [{ ...source.ruleDocuments[0]!, id: 'chapter-approved', slug: 'chapter-approved' }],
    }),
    catalogue: () => null,
    rules: () => null,
  })!

  expect(referenceDocument(corpus, 'rule:0f10beea-e594-4a21-9c0a-67d59f07ccce:1.1')?.id).toBe('rule:chapter-approved:1.1')
})

it('finds no rule by a legacy section id, or by an unmapped document id that only looks like a mapped page', () => {
  const source = canonical('one', 'Move')
  const corpus = referenceCorpusFor({
    canonicalCatalogue: () => ({
      ...source,
      ruleDocuments: [{ ...source.ruleDocuments[0]!, id: 'event-companion', slug: 'event-companion' }],
    }),
    catalogue: () => null,
    rules: () => null,
  })!

  expect([
    referenceDocument(corpus, 'rule:04ea9be5-6df8-43c6-b93e-5a33fe32770e:1.1'),
    referenceDocument(corpus, 'rule:event-companion/typo:1.1'),
  ]).toEqual([undefined, undefined])
})

// A section listing several rules groups their summaries, and each keeps what it was checked against.
it('keeps each grouped rule’s official source, citations and provisional marker', () => {
  const citations = [{ type: 'publisher', title: 'A faction pack' }]
  expect(
    summariesUnder([
      { name: 'Sourced', summary: { blocks: [], questions: [], source: { title: 'A faction pack' }, citations } },
      { name: 'Copied', summary: { blocks: [], questions: [], provisional: true } },
      { name: 'Unsummarized', summary: null },
    ])?.grouped,
  ).toEqual([
    { name: 'Sourced', source: { title: 'A faction pack' }, citations },
    { name: 'Copied', provisional: true },
  ])
})

it('tells an agent reading Markdown what each grouped rule was checked against', () => {
  const markdown = referenceDocumentMarkdown({
    id: 'detachment:test:test',
    kind: 'detachment',
    title: 'Test',
    faction: null,
    url: '/test',
    revisions: {},
    attribution: [],
    sections: [
      {
        id: 'keyword-rules',
        title: 'Keyword rules',
        text: '',
        url: '/test#keyword-rules',
        ruleSummary: {
          text: 'Both.',
          grouped: [
            { name: 'Sourced', source: { title: 'Faction Pack', page: '3' } },
            { name: 'Copied', provisional: true },
          ],
        },
      },
    ],
  })
  expect([markdown.includes('Checked against (Sourced): Faction Pack, page 3'), markdown.includes('Provisional (Copied):')]).toEqual([
    true,
    true,
  ])
})

it('tells an agent reading Markdown what a summary was checked against, and that a provisional one was not', () => {
  const document: ReferenceDocument = {
    id: 'rule:core:1.1',
    kind: 'rule',
    title: 'Move',
    faction: null,
    url: '/rules/core/movement#1.1',
    revisions: {},
    attribution: [],
    sections: [
      {
        id: 'checked',
        title: 'Checked',
        text: '1.1',
        url: '/rules/core/movement#1.1',
        ruleSummary: { text: 'Move one unit.', source: { title: 'Faction Pack', url: 'https://example.com/pack.pdf', page: '3' } },
      },
      {
        id: 'unchecked',
        title: 'Unchecked',
        text: '1.2',
        url: '/rules/core/movement#1.2',
        ruleSummary: { text: 'Hold.', provisional: true },
      },
    ],
  }
  const markdown = referenceDocumentMarkdown(document)
  expect([
    markdown.includes('Checked against: Faction Pack, page 3 (https://example.com/pack.pdf)'),
    markdown.includes('Provisional:'),
  ]).toEqual([true, true])
})

// Markdown credits what JSON does: each publication a summary cites and the VS Data record it is, a grouped rule's by its name.
it('tells an agent reading Markdown what a summary cites and which VS Data record it is', () => {
  const markdown = referenceDocumentMarkdown({
    id: 'detachment:test:test',
    kind: 'detachment',
    title: 'Test',
    faction: null,
    url: '/test',
    revisions: {},
    attribution: [],
    sections: [
      {
        id: 'stratagem-focused-fire',
        title: 'Focused Fire',
        text: '1 CP',
        url: '/test#stratagem-focused-fire',
        ruleSummary: {
          text: 'Hit more often.',
          citations: [
            { type: 'app', title: 'Warhammer 40,000 app', appVersion: '1.2', dataBuild: 456 },
            { type: 'publisher', title: 'Faction Pack', page: '3', url: 'https://example.com/pack.pdf' },
          ],
          record: { kind: 'ability', id: 'necrons.test.focused-fire' },
        },
      },
      {
        id: 'keyword-rules',
        title: 'Keyword rules',
        text: '',
        url: '/test#keyword-rules',
        ruleSummary: {
          text: 'Anti.',
          grouped: [
            { name: 'Anti', citations: [{ type: 'publisher', title: 'Core Rules' }], record: { kind: 'weapon-ability', id: 'anti' } },
          ],
        },
      },
    ],
  })
  expect(markdown.split('\n').filter((line) => /^(Cites|VS Data record)/.test(line))).toEqual([
    'Cites: Warhammer 40,000 app (version 1.2, data build 456); Faction Pack, page 3 (https://example.com/pack.pdf)',
    'VS Data record: ability necrons.test.focused-fire',
    'Cites (Anti): Core Rules',
    'VS Data record (Anti): weapon-ability anti',
  ])
})

it('finds a rule by the id its former address gave it', () => {
  const corpus = referenceCorpusFor({ canonicalCatalogue: () => canonical('one', 'Move'), catalogue: () => null, rules: () => null })!

  expect(referenceDocument(corpus, 'rule:core:move-uuid')?.id).toBe('rule:core:1.1')
})

const missionRules = {
  attribution: 'Mission data attribution',
  dispositions: new Map([
    ['disruption', 'Disruption'],
    ['take-and-hold', 'Take and Hold'],
  ]),
  dispositionDetails: [
    { id: 'disruption', name: 'Disruption', text: 'Break the opposing force.' },
    { id: 'take-and-hold', name: 'Take and Hold', text: null },
  ],
  missions: new Map([
    [
      'chapter-approved-2026-2027|disruption|take-and-hold',
      {
        id: 'death-trap',
        name: 'Death Trap',
        roundCap: 15,
        gameCap: 45,
        secondaryRoundCap: 15,
        secondaryGameCap: 45,
        source: 'Chapter Approved 2026-2027',
        packId: 'chapter-approved-2026-2027',
        deploymentIds: ['hammer-and-anvil'],
      },
    ],
  ]),
  primaries: [
    {
      key: 'death-trap',
      name: 'Death Trap',
      awards: [
        {
          vp: 5,
          per: null,
          max: null,
          mode: null,
          group: null,
          criteria: 'Trap an objective.',
          trigger: {
            timing: 'end-of-turn',
            phase: null,
            playerTurn: 'your-turn',
            roundMin: null,
            roundMax: null,
          },
        },
      ],
      actions: [],
      whenDrawn: null,
    },
  ],
  secondaries: [
    {
      key: 'behind-enemy-lines',
      name: 'Behind Enemy Lines',
      awards: [
        {
          vp: 4,
          per: null,
          max: null,
          mode: null,
          group: null,
          criteria: 'One unit is wholly within the enemy deployment zone.',
          trigger: { timing: 'end-of-turn', phase: null, playerTurn: 'your-turn', roundMin: null, roundMax: null },
        },
      ],
      actions: [],
      whenDrawn: { operation: 'redraw', roundMax: 1, heldCards: ['engage-on-all-fronts'] },
    },
  ],
  missionTwists: new Map([['chapter-approved-2026-2027', [{ id: 'fog-of-war', name: 'Fog of War', changesPrimary: true }]]]),
  fixedSecondaryCaps: new Map([['chapter-approved-2026-2027', 20]]),
  deployments: [
    {
      id: 'hammer-and-anvil',
      name: 'Hammer and Anvil',
      description: 'Deploy lengthways.',
      zones: [
        {
          player: 'attacker',
          name: 'Attacker zone',
          colour: '#ffffff',
          points: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
          ],
        },
      ],
      objectives: [{ x: 30, y: 22 }],
    },
  ],
  terrainLayouts: [
    {
      id: 'layout-a',
      name: 'Layout A',
      description: 'Symmetrical ruins.',
      matchupId: 'disruption-vs-take-and-hold',
      variant: 1,
      deploymentId: 'hammer-and-anvil',
      pieces: [
        {
          id: 'ruin-a',
          name: 'Ruin A',
          type: 'ruin',
          templateId: 'ruin',
          position: { x: 12, y: 8 },
          rotation: 90,
          mirror: null,
          parentAreaId: null,
        },
      ],
      geometry: { areas: [] },
    },
  ],
} as unknown as LoadedRules

function missionCorpus(rules = missionRules) {
  return referenceCorpusFor({
    canonicalCatalogue: () => canonical('one', 'Rule text.'),
    catalogue: () => null,
    rules: () => rules,
    factions: [
      {
        id: 'orks',
        slug: 'orks',
        displayName: 'Orks',
        icon: null,
        referenceDetachmentIds: ['war-horde'],
        detachments: [
          { id: 'war-horde', slug: 'war-horde', name: 'War Horde', dispositions: [{ id: 'disruption' }], reference: { points: 60 } },
        ],
      },
    ],
  })!
}

function rulesWithObjectiveLayouts() {
  const [layout] = missionRules.terrainLayouts
  const mission = missionRules.missions.get('chapter-approved-2026-2027|disruption|take-and-hold')!
  const marker = { id: 'center-ruin', type: 'central', position: { x: 30, y: 22 } } as const
  const first = {
    ...layout!,
    name: 'Disruption / Take and Hold - Layout A',
    objectives: [marker],
    geometry: {
      board: { width: 60, height: 44 },
      areas: [
        {
          id: 'center-ruin',
          name: 'Center ruin',
          points: [
            { x: 27, y: 19 },
            { x: 33, y: 19 },
            { x: 30, y: 25 },
          ],
          markers: [],
          objective: { position: marker.position, group: null, central: true },
          group: null,
          measurements: [],
          parts: [],
        },
      ],
    },
  }
  const second = {
    ...layout!,
    id: 'layout-b',
    name: 'Disruption / Disruption - Layout B',
    matchupId: 'disruption-vs-disruption',
    variant: 2,
    geometry: null,
    objectives: null,
  }
  return {
    marker,
    first,
    second,
    rules: {
      ...missionRules,
      missions: new Map([...missionRules.missions, ['chapter-approved-2026-2027|take-and-hold|disruption', mission]]),
      terrainLayouts: [first, second],
    },
  }
}

it('serves the objective set of the selected layout and lists both sets on the shared deployment', () => {
  const { marker, first, second, rules } = rulesWithObjectiveLayouts()
  const corpus = missionCorpus(rules)
  const result = missionMatchup(corpus, rules, {
    yourDisposition: 'Disruption',
    opponentDisposition: 'Take and Hold',
    includeObjectives: true,
  })
  expect(missionMatchupSchema.parse('matchup' in result ? result.matchup : null)).toMatchObject({
    terrain: [{ id: 'layout-a', deploymentId: 'hammer-and-anvil', objectives: [marker] }],
    deployments: [{ id: 'hammer-and-anvil' }],
  })
  expect(referenceRecord(corpus, rules, 'terrain:layout-a')).toMatchObject({ data: { objectives: [marker] } })
  expect(referenceRecord(corpus, rules, 'deployment:hammer-and-anvil')).toMatchObject({
    data: {
      objectiveSets: [
        { terrainId: 'layout-a', matchupId: first.matchupId, objectives: [marker] },
        { terrainId: 'layout-b', matchupId: second.matchupId, objectives: null },
      ],
    },
  })
  expect(referenceDocumentMarkdown(corpus.byId.get('terrain:layout-a')!)).toContain('Central at (30, 22) inches.')
  const deploymentText = referenceDocumentMarkdown(corpus.byId.get('deployment:hammer-and-anvil')!)
  expect(deploymentText).toContain(
    '### Disruption / Take and Hold - Layout A\nObjective coordinates are measured from the top-left corner of the board.\n- Central at (30, 22) inches.',
  )
  expect(deploymentText).toContain('### Disruption / Disruption - Layout B\nLayout objective set unavailable.')
})

it.each([{}, { includeObjectives: false }])('keeps the default matchup terrain shape (%j)', (options) => {
  const { rules } = rulesWithObjectiveLayouts()
  const result = missionMatchup(missionCorpus(rules), rules, {
    yourDisposition: 'Disruption',
    opponentDisposition: 'Take and Hold',
    ...options,
  })
  expect(result).toHaveProperty('matchup.terrain.0.id', 'layout-a')
  expect(result).not.toHaveProperty('matchup.terrain.0.objectives')
  expect(result).not.toHaveProperty('matchup.terrain.0.objectiveSource')
})

it.each([null, undefined])('reports an unavailable objective set in an opted-in matchup (%s)', (objectives) => {
  const { first, rules } = rulesWithObjectiveLayouts()
  const unavailable = { ...rules, terrainLayouts: [{ ...first, objectives }] }
  const result = missionMatchup(missionCorpus(unavailable), unavailable, {
    yourDisposition: 'Disruption',
    opponentDisposition: 'Take and Hold',
    includeObjectives: true,
  })
  expect(result).toHaveProperty('matchup.terrain.0.objectives', null)
})

it('credits Battlemaster on a primary mission that includes its objective placements', () => {
  const { rules } = rulesWithObjectiveLayouts()
  const corpus = missionCorpus(rules)
  expect(referenceRecord(corpus, rules, 'mission:chapter-approved-2026-2027:death-trap')).toMatchObject({
    document: { revisions: { battlemaster: 'one' }, attribution: expect.arrayContaining(['Terrain geometry provided by Battlemaster']) },
  })
})

it('includes the force disposition matrix and primary mission scoring', () => {
  const corpus = missionCorpus()
  const document = corpus.byId.get('mission-pack:chapter-approved-2026-2027')!
  const mission = corpus.byId.get('mission:chapter-approved-2026-2027:death-trap')!
  const secondary = corpus.byId.get('mission:secondary:behind-enemy-lines')!
  const deployment = corpus.byId.get('deployment:hammer-and-anvil')!
  const terrain = corpus.byId.get('terrain:layout-a')!

  expect(document).toMatchObject({ kind: 'mission', title: 'Chapter Approved 2026-2027', url: '/missions/chapter-approved-2026-2027' })
  expect(document.sections.find((entry) => entry.id === 'matrix')?.text).toContain('Disruption vs Take and Hold: Death Trap')
  expect(document.sections.find((entry) => entry.id === 'force-dispositions')?.text).toContain('Break the opposing force.')
  expect(document.sections.find((entry) => entry.id === 'mission-limits')?.text).toContain(
    'Each fixed secondary mission can score at most 20 VP.',
  )
  expect(document.sections.find((entry) => entry.id === 'twist-fog-of-war')?.text).toBe(
    'A mission twist that changes the primary missions.',
  )
  expect(mission.sections.find((entry) => entry.id === 'mission-death-trap')).toMatchObject({
    url: '/missions/chapter-approved-2026-2027/matchups/disruption/take-and-hold#mission-death-trap',
    text: expect.stringMatching(/Trap an objective\..*5 VP/s),
  })
  expect(secondary).toMatchObject({
    kind: 'mission',
    url: '/missions/chapter-approved-2026-2027/secondaries/behind-enemy-lines',
    sections: [expect.objectContaining({ text: expect.stringMatching(/One unit is wholly within.*When drawn: redraw/s) })],
  })
  expect(deployment).toMatchObject({
    kind: 'deployment',
    url: expect.stringContaining('#deployment-hammer-and-anvil'),
    sections: [expect.objectContaining({ text: expect.stringContaining('1 objective markers.') })],
  })
  expect(
    corpus.byId
      .get('disposition:disruption')
      ?.sections.slice(1)
      .map(({ id, text }) => ({ id, text })),
  ).toEqual([
    { id: 'missions-chapter-approved-2026-2027', text: 'vs Take and Hold: Death Trap' },
    { id: 'detachments', text: 'Orks: War Horde (60 DP)' },
  ])
  expect(terrain).toMatchObject({
    kind: 'terrain',
    url: expect.stringContaining('#terrain-layout-a'),
    sections: [expect.objectContaining({ text: expect.stringMatching(/Ruin A: ruin at 12, 8.*exact terrain areas/s) })],
  })
})

it('credits mission references to VS Data at its release revision', () => {
  const corpus = missionCorpus()
  const ids = [
    'mission-pack:chapter-approved-2026-2027',
    'mission:chapter-approved-2026-2027:death-trap',
    'mission:secondary:behind-enemy-lines',
    'deployment:hammer-and-anvil',
    'terrain:layout-a',
    'disposition:disruption',
  ]

  expect(ids.map((id) => ({ id, attribution: corpus.byId.get(id)?.attribution, revisions: corpus.byId.get(id)?.revisions }))).toEqual([
    { id: ids[0], attribution: [VS_DATA_ATTRIBUTION], revisions: { summaries: 'one' } },
    { id: ids[1], attribution: [VS_DATA_ATTRIBUTION], revisions: { summaries: 'one' } },
    { id: ids[2], attribution: [VS_DATA_ATTRIBUTION], revisions: { summaries: 'one' } },
    {
      id: ids[3],
      attribution: [VS_DATA_ATTRIBUTION, 'Terrain geometry provided by Battlemaster'],
      revisions: { summaries: 'one', battlemaster: 'one' },
    },
    {
      id: ids[4],
      attribution: [VS_DATA_ATTRIBUTION, 'Terrain geometry provided by Battlemaster'],
      revisions: { summaries: 'one', battlemaster: 'one' },
    },
    { id: ids[5], attribution: [VS_DATA_ATTRIBUTION], revisions: { summaries: 'one' } },
  ])
})

it('credits a King of the Colosseum arena and its deployment to VS Data and their diagram publishers', () => {
  const arena = { ...missionRules.terrainLayouts[0]!, id: 'arena', matchupId: KOTC_MATCHUP_ID, pieces: [] }
  const corpus = missionCorpus({ ...missionRules, terrainLayouts: [arena] })
  const credit = {
    attribution: [VS_DATA_ATTRIBUTION, 'Battlefield diagrams from Play On Tabletop and Frontline Gaming'],
    revisions: { summaries: 'one' },
  }

  expect(
    ['terrain:arena', 'deployment:hammer-and-anvil'].map((id) => {
      const { attribution, revisions } = corpus.byId.get(id)!
      return { attribution, revisions }
    }),
  ).toEqual([credit, credit])
})

it('does not construct a reference without an active canonical snapshot', () => {
  expect(referenceCorpusFor({ canonicalCatalogue: () => null, catalogue: () => null, rules: () => null })).toBeNull()
})

it('stops serving a previously active snapshot when it is revoked', () => {
  let active: CanonicalCatalogue | null = canonical('one', 'First snapshot.')
  const sources = { canonicalCatalogue: () => active, catalogue: () => null, rules: () => null }

  expect(referenceCorpusFor(sources)).not.toBeNull()
  active = null
  expect(referenceCorpusFor(sources)).toBeNull()
})

it('keeps missing source descriptions explicit in bounded documents', () => {
  const source = canonical('one', 'Rule text.')
  source.detachments.push({
    catalogueId: 'test',
    faction: 'Test Faction',
    factionSlug: 'test',
    id: 'detachment',
    slug: 'detachment',
    name: 'Detachment',
    points: null,
    dispositions: [],
    rules: [{ name: 'Unknown Rule', description: null }],
    enhancements: [{ name: 'Unknown Enhancement', points: null, description: null }],
    upgrades: [],
    stratagems: [],
    keywordRules: [],
    attribution: 'Community data',
  })

  const document = referenceCorpusFor({ canonicalCatalogue: () => source, catalogue: () => null, rules: () => null })!.byId.get(
    'detachment:test:detachment',
  )!

  expect(document.sections.filter((entry) => entry.text === 'Description unavailable.').map((entry) => entry.id)).toEqual([
    'rule-unknown-rule',
    'enhancement-unknown-enhancement',
  ])
})

// A VS pick's ability the catalogue prints no text for is still a rule its section summarizes, by the VS Data record it
// carries, with no placeholder beside it; one whose record has no summary says its description is unavailable and serves none.
it('summarizes a datasheet ability by the VS Data record it carries, with no printed text', () => {
  const loaded = bookOf({ name: 'Example Army', selectionEntries: [{ id: 'unit', name: 'Test Unit', type: 'unit' }] })
  loaded.factionContents.set('example-army', withCards('Example Army', new Map([['Test Unit', card()]])))
  const compiled = compileCanonicalCatalogue(loaded, { definitions: 'one' })
  const keyed = (id: string, name: string, vsDataId: string) => ({ id, name, description: null, kind: 'wargear' as const, vsDataId })
  const source = {
    ...compiled,
    datasheets: compiled.datasheets.map((sheet) => ({
      ...sheet,
      abilities: [keyed('vs-signal', 'Signal', 'example.unit.signal'), keyed('vs-missing', 'Missing', 'example.unit.missing')],
    })),
  }
  const summary = { blocks: [{ paragraph: [{ text: 'Call in support.' }] }], questions: [] }
  const summaries = {
    holderOf: () => null,
    unitsIn: () => ({ units: {}, abilities: { 'example.unit.signal': summary }, aliases: {} }),
    recordsIn: () => null,
    summariesByKey: (_edition: string | null, keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, null])),
    abilities: () => ({}),
    coreRules: () => ({}),
  } as unknown as VsDataSummaries
  const document = referenceCorpusFor({ canonicalCatalogue: () => source, catalogue: () => null, rules: () => null, summaries })!.byId.get(
    'datasheet:example-army:test-unit',
  )!

  expect(
    document.sections
      .filter((entry) => entry.id.startsWith('ability-'))
      .map(({ id, text, ruleSummary }) => ({ id, text, summary: ruleSummary?.text })),
  ).toEqual([
    { id: 'ability-vs-signal', text: '', summary: 'Call in support.' },
    { id: 'ability-vs-missing', text: 'Description unavailable.', summary: undefined },
  ])
})

it.each([
  ['the combined reference', false],
  ["an edition's own reference", true],
])(
  'opens a record of another rules version on the base page of that name, or its faction page where the base lacks it, from %s',
  (_, editionRead) => {
    const detachment = (factionSlug: string, slug: string) => ({
      catalogueId: factionSlug,
      faction: 'Test Faction',
      factionSlug,
      id: slug,
      slug,
      name: slug,
      points: null,
      dispositions: [],
      rules: [{ name: 'Rule', description: null }],
      enhancements: [],
      upgrades: [],
      stratagems: [],
      keywordRules: [],
      attribution: 'Community data',
    })
    const base = canonical('one', 'Rule text.')
    base.detachments.push(detachment('test', 'kept'))
    const source = editionRead ? canonical('one', 'Rule text.') : base
    source.detachments.push(detachment('previous~test', 'kept'), detachment('previous~test', 'dropped'))
    const edition = { id: 'previous', slug: 'codex-2026-10-13', name: 'Codex', status: 'released' as const }
    const corpus = referenceCorpusFor({
      canonicalCatalogue: () => source,
      ...(editionRead ? { baseCatalogue: () => base } : {}),
      catalogue: () => null,
      rules: () => null,
      factions: [
        { id: 'test', slug: 'test', displayName: 'Test Faction', isDefault: true, ...noDetachments },
        { id: 'previous~test', slug: 'previous~test', displayName: 'Test Faction', edition, isDefault: false, ...noDetachments },
      ],
    })!
    const urls = (id: string) => [corpus.byId.get(id)!.url, corpus.byId.get(id)!.sections[0]?.url]

    expect([urls('detachment:previous~test:kept'), urls('detachment:previous~test:dropped')]).toEqual([
      ['/factions/test-faction/detachments/kept', '/factions/test-faction/detachments/kept#summary'],
      ['/factions/test-faction', '/factions/test-faction#summary'],
    ])
  },
)

it('shares one build among concurrent reads of a corpus', async () => {
  const loaded = bookOf({ name: 'Example Army', selectionEntries: [{ id: 'unit', name: 'Test Unit', type: 'unit' }] })
  loaded.factionContents.set('example-army', withCards('Example Army', new Map([['Test Unit', card()]])))
  const compiled = compileCanonicalCatalogue(loaded, { definitions: 'one' })
  const sources = { canonicalCatalogue: () => compiled, fullCatalogue: () => compiled, catalogue: () => loaded, rules: () => null }

  const [first, second] = await Promise.all([referenceCorpusCooperatively(sources), referenceCorpusCooperatively(sources)])

  expect(first).not.toBeNull()
  expect(second).toBe(first)
})

it('finds a mission record by the Game Datacards ID it once had', () => {
  const document = { id: 'mission:secondary:chapter-approved-2026-2027.assassination' } as ReferenceDocument
  const byId = new Map([[document.id, document]])
  expect(referenceDocument({ byId }, 'mission:secondary:56ceebfa-1be3-4520-a7cb-10b5e8b2a150')).toBe(document)
})

// Every Tyranids datasheet repeats Synapse, so a Trygon's would read as a SYNAPSE unit's without saying it holds no keyword.
it('says whether a datasheet holds the keyword an army rule it repeats is named for', () => {
  const loaded = bookOf({ name: 'Example Army', selectionEntries: [{ id: 'unit', name: 'Test Unit', type: 'unit' }] })
  loaded.factionContents.set('example-army', withCards('Example Army', new Map([['Test Unit', card()]])))
  const compiled = compileCanonicalCatalogue(loaded, { definitions: 'one' })
  const sheet = compiled.datasheets[0]!
  const synapse = { id: 'synapse', name: 'Synapse', description: 'Army rule text.', kind: 'faction' as const }
  const sheetOf = (slug: string, keywords: string[]) => ({
    ...sheet,
    id: slug,
    slug,
    name: slug,
    keywords,
    abilities: [synapse],
    referenceRoute: { catalogueId: 'example-army', slug },
  })
  const corpus = referenceCorpusFor({
    canonicalCatalogue: () => ({ ...compiled, datasheets: [sheetOf('swarmlord', ['Monster', 'Synapse']), sheetOf('trygon', ['Monster'])] }),
    catalogue: () => loaded,
    rules: () => null,
    factions: [{ id: 'cat', slug: 'example-army', displayName: 'Example Army', ...noDetachments }],
  })!
  const synapseOf = (slug: string) =>
    corpus.byId.get(`datasheet:example-army:${slug}`)?.sections.find((section) => section.id === 'ability-synapse')

  expect(synapseOf('trygon')).toMatchObject({
    title: 'Synapse (army rule)',
    text: expect.stringContaining("doesn't have the SYNAPSE keyword"),
  })
  expect(synapseOf('swarmlord')?.text).toContain('This unit has the SYNAPSE keyword.')
})
