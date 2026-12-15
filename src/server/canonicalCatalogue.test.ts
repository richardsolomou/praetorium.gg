import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { ability, bookOf, card, categories, points, system, withCards } from './catalogue.fixtures'
import {
  CANONICAL_CATALOGUE_COMPILER_VERSION,
  CANONICAL_CATALOGUE_FORMAT,
  canonicalCatalogueSteps,
  compileCanonicalCatalogue,
  completeStepsCooperatively,
  compileCanonicalCatalogueFromSnapshot,
  compileCanonicalRuleDocuments,
  loadCanonicalCatalogue,
  loadEditionCanonicalCatalogue,
  readCanonicalCatalogue,
  referenceCatalogue,
  writeCanonicalCatalogue,
} from './canonicalCatalogue'
import { DATACARDS_ATTRIBUTION, type DatasheetDetails } from '../shared/datacards'
import { loadoutItemsIn } from '../core/loadoutItems'
import type { SelectionEntry } from '../core/catalogue'
import type { LoadedRules } from '../shared/rules'
import { vsRosterData } from '../shared/vsDataLegality'

const revisions = { definitions: 'definitions-revision', datacards: 'datacards-revision' }

const squad: SelectionEntry = {
  id: 'squad',
  name: 'Squad',
  type: 'unit',
  costs: points(100),
  categoryLinks: categories('Infantry', 'Battleline'),
  profiles: [
    {
      id: 'unit',
      name: 'Squad',
      typeName: 'Unit',
      characteristics: [
        { name: 'T', $text: '4' },
        { name: 'Future stat', $text: '2+' },
      ],
    },
  ],
  selectionEntries: [
    {
      id: 'gun',
      name: 'Rifle',
      type: 'upgrade',
      profiles: [{ id: 'weapon', name: 'Rifle', typeName: 'Ranged Weapons', characteristics: [{ name: 'A', $text: '2' }] }],
    },
  ],
}

function catalogue(selectionEntries = [squad]) {
  const loaded = bookOf({ selectionEntries })
  const content = withCards('Test catalogue', new Map([['Squad', card({ composition: ['1 Squad'] })]]))
  loaded.factionContents.set('test-catalogue', content)
  loaded.datacards.factions.set('test-catalogue', content)
  return loaded
}

/** The test catalogue with VS Data defining its Squad as `host.squad`, of a Sergeant and 4–9 Troopers. */
function withVsSquad() {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  return {
    ...catalogue(),
    vsRoster: vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: record('Host', {}) },
          unit: { 'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [5, 10] }) },
          model: {
            'host.squad.sergeant': record('Sergeant', { unit: 'host.squad', min: 1, max: 1, wargear: {} }),
            'host.squad.trooper': record('Trooper', { unit: 'host.squad', min: 4, max: 9, wargear: {} }),
          },
        },
      },
      { books: { cat: 'host' }, detachments: {}, units: { squad: 'host.squad' }, enhancements: {} },
      null,
      () => 'Squad',
    ),
  }
}

describe('canonical catalogue', () => {
  it('retains authored attribution on reference datasheets', () => {
    const loaded = catalogue()
    loaded.factionContents.get('test-catalogue')!.attribution = 'Community codex preview'

    expect(compileCanonicalCatalogue(loaded, revisions).datasheets[0]?.attribution).toBe('Community codex preview')
  })
  it('prints VS Data copy tiers and attributes their points to VS Data', () => {
    const loaded = catalogue()
    loaded.vsPoints = {
      books: {},
      factions: {},
      units: {
        squad: {
          faction: 'test',
          tiers: [
            { copies: { from: 1, to: 2 }, costs: [{ models: 1, points: 90 }] },
            { copies: { from: 3 }, costs: [{ models: 1, points: 105 }] },
          ],
          wargear: [],
        },
      },
      detachments: {},
    }
    const sheet = compileCanonicalCatalogue(loaded, revisions).datasheets[0]
    expect({ costs: sheet?.costs, provenance: sheet?.provenance.fields.costs }).toEqual({
      costs: [
        { models: '1', cost: '90', keyword: null, faction: null, detachment: null, copies: 'Your 1st To 2nd Units Cost' },
        { models: '1', cost: '105', keyword: null, faction: null, detachment: null, copies: 'Your 3rd + Unit Costs' },
      ],
      provenance: { sources: ['summaries'], strategy: 'single-source' },
    })
  })
  it('counts the models of a datasheet VS Data defines as its unit fields them', () => {
    const loaded = withVsSquad()

    expect(compileCanonicalCatalogue(loaded, revisions).datasheets[0]?.composition).toEqual([
      '1 × Sergeant',
      '4–9 × Trooper',
      '5 or 10 models in all',
    ])
  })
  it("prints VS Data's rows for other armies and Detachments labelled with them, beside its own list's price", () => {
    const loaded = catalogue()
    loaded.vsPoints = {
      books: { cat: 'agents' },
      factions: { agents: { name: 'Agents of the Imperium' } },
      units: {
        squad: {
          faction: 'agents',
          tiers: [
            {
              copies: { from: 1 },
              costs: [
                { models: 1, points: 55, composition: 'in an army of Agents' },
                { models: 1, points: 65, composition: 'as Imperium' },
                { models: 1, points: 75, composition: 'in the Veiled Blade Detachment' },
              ],
            },
          ],
          wargear: [],
        },
      },
      detachments: { 'veiled-blade': { faction: 'agents', name: 'Veiled Blade', dp: 1, enhancements: [] } },
    }
    const sheet = compileCanonicalCatalogue(loaded, revisions).datasheets[0]
    expect({ points: sheet?.points, costs: sheet?.costs }).toEqual({
      points: 55,
      costs: [
        { models: '1', cost: '55', keyword: null, faction: null, detachment: null },
        { models: '1', cost: '65', keyword: null, faction: null, detachment: null, allied: 'Imperium' },
        { models: '1', cost: '75', keyword: null, faction: null, detachment: 'Veiled Blade' },
      ],
    })
  })
  it('compiles upstream labels into one typed datasheet with provenance', () => {
    const compiled = compileCanonicalCatalogue(catalogue(), revisions)

    expect(compiled.datasheets[0]).toMatchObject({
      catalogueId: 'cat',
      faction: 'Test catalogue',
      name: 'Squad',
      attribution: DATACARDS_ATTRIBUTION,
      composition: ['1 Squad'],
      profiles: [
        {
          kind: 'unit',
          values: [
            { name: 'T', value: '4', kind: 'toughness' },
            { name: 'Future stat', value: '2+', kind: 'other' },
          ],
        },
        { kind: 'ranged-weapon', values: [{ name: 'A', value: '2', kind: 'attacks' }] },
      ],
      provenance: {
        definitions: { revision: 'definitions-revision', entryId: 'squad' },
        datacards: { revision: 'datacards-revision', resolution: 'normalized-name' },
        rules: null,
        fields: {
          keywords: { sources: ['definitions'], strategy: 'single-source' },
          abilities: { sources: ['definitions'], strategy: 'single-source' },
          relationships: { sources: ['definitions'], strategy: 'single-source' },
        },
      },
    })
  })

  it.each([
    ['composition', { composition: ['1 Squad'] }],
    ['costs', { points: [{ models: '1', cost: '100', keyword: null, faction: null, detachment: null }] }],
    ['loadout', { loadout: 'This unit is equipped with one rifle.' }],
    ['wargear', { wargear: ['One rifle'] }],
    ['wargear groups', { wargearGroups: [{ instruction: 'Choose one.', options: ['One rifle'] }] }],
  ] as [string, Partial<DatasheetDetails>][])('attributes Game Datacards when it solely supplies %s', (_, details) => {
    const loaded = catalogue()
    loaded.factionContents.get('test-catalogue')!.datasheetDetails.set('Squad', card(details))

    expect(compileCanonicalCatalogue(loaded, revisions).datasheets[0]?.attribution).toBe(DATACARDS_ATTRIBUTION)
  })

  it('attributes a rules-backed ability reclassification', () => {
    const loaded = bookOf({
      selectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          costs: points(100),
          categoryLinks: categories('Faction: Test catalogue'),
          selectionEntries: [
            {
              id: 'upgrade',
              name: 'Death in the Dark',
              type: 'upgrade',
              profiles: [ability('upgrade-ability', 'Death in the Dark')],
            },
          ],
        },
      ],
    })
    const rules = {
      abilityDescriptions: new Map(),
      factionKeys: new Map(),
      factionNames: new Map(),
      ruleDocuments: [],
      detachmentDetails: new Map([
        [
          'test-catalogue',
          new Map([
            [
              'detachment',
              {
                id: 'detachment',
                name: 'Detachment',
                points: null,
                dispositions: [],
                rules: [],
                enhancements: [],
                upgrades: [{ name: 'Death in the Dark', points: 15, description: 'Strike from concealment.' }],
                stratagems: [],
              },
            ],
          ]),
        ],
      ]),
    } as Partial<LoadedRules> as LoadedRules

    const sheet = compileCanonicalCatalogue(loaded, revisions, rules).datasheets[0]

    expect(sheet?.provenance.fields.abilities.sources).toEqual(['definitions', 'datacards'])
    expect(sheet?.attribution).toBe(DATACARDS_ATTRIBUTION)
  })

  it('reports uncertain joins and fields rather than guessing', () => {
    expect(compileCanonicalCatalogue(catalogue(), revisions).issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'unclassified-characteristic', entryId: 'squad', path: '/profiles/0/values/1' }),
        expect.objectContaining({ kind: 'source-name-fallback', entryId: 'squad' }),
      ]),
    )
  })

  it('omits a summary point when the printed table has more than one unconditional price', () => {
    const loaded = catalogue()
    loaded.factionContents.get('test-catalogue')!.datasheetDetails.set(
      'Squad',
      card({
        points: [
          { models: '5', cost: '100', keyword: null, faction: null, detachment: null },
          { models: '10', cost: '180', keyword: null, faction: null, detachment: null },
        ],
      }),
    )

    expect(compileCanonicalCatalogue(loaded, revisions).datasheets[0]).toMatchObject({
      points: null,
      provenance: { fields: { points: { sources: ['definitions', 'datacards'], strategy: 'unresolved' } } },
    })
  })

  it('does not link relationships to datasheets omitted from the canonical catalogue', () => {
    const loaded = bookOf({
      name: 'Test catalogue',
      selectionEntries: [
        {
          id: 'leader',
          name: 'Leader',
          type: 'model',
          costs: points(100),
          categoryLinks: categories('Faction: Test catalogue'),
          infoGroups: [
            {
              id: 'leader-group',
              name: 'Leader',
              profiles: [
                {
                  id: 'leader-profile',
                  name: 'Leader',
                  characteristics: [
                    {
                      name: 'Description',
                      $text: 'This model can be attached to the following units:\n■ RETIRED GUARD\n■ CURRENT\u00a0GUARD',
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: 'retired-guard',
          name: 'Retired Guard',
          type: 'unit',
          hidden: true,
          costs: points(100),
          categoryLinks: categories('Faction: Test catalogue'),
        },
        {
          id: 'current-guard',
          name: 'Current Guard',
          type: 'unit',
          costs: points(100),
          categoryLinks: categories('Faction: Test catalogue'),
        },
      ],
    })

    const attachments = compileCanonicalCatalogue(loaded, revisions).datasheets.find((sheet) => sheet.id === 'leader')?.attachments
    expect(attachments).toContainEqual(expect.objectContaining({ name: 'RETIRED GUARD', route: null }))
    expect(attachments).toContainEqual(
      expect.objectContaining({ name: 'Current Guard', route: { catalogueId: 'test-catalogue', slug: 'current-guard' } }),
    )
  })

  it('gives Legends and Crucible datasheets reference pages', () => {
    const loaded = bookOf({
      name: 'Test catalogue',
      selectionEntries: [
        {
          id: 'old-guard',
          name: 'Old Guard [Legends]',
          type: 'unit',
          costs: points(100),
          categoryLinks: categories('Faction: Test catalogue'),
        },
      ],
    })
    expect(compileCanonicalCatalogue(loaded, revisions).datasheets.map((sheet) => sheet.slug)).toEqual(['old-guard-legends'])
  })

  it('prices a datasheet no field manual or card prices from the catalogue, at its smallest size', () => {
    const loaded = bookOf({
      name: 'Test catalogue',
      selectionEntries: [
        {
          id: 'old-guard',
          name: 'Old Guard [Legends]',
          type: 'unit',
          costs: points(100),
          categoryLinks: categories('Faction: Test catalogue'),
        },
      ],
    })
    expect(compileCanonicalCatalogue(loaded, revisions).datasheets[0]?.costs).toEqual([
      { models: '1', cost: '100', keyword: null, faction: null, detachment: null },
    ])
  })

  it('reports a source-specific profile type while preserving it for generic rendering', () => {
    const loaded = bookOf({
      selectionEntries: [
        {
          id: 'officer',
          name: 'Officer',
          type: 'unit',
          profiles: [{ id: 'orders', name: 'Take Aim', typeName: 'Orders', characteristics: [{ name: 'Orders', $text: 'Rule' }] }],
        },
      ],
    })

    expect(compileCanonicalCatalogue(loaded, revisions).issues).toContainEqual(
      expect.objectContaining({ kind: 'unclassified-profile', entryId: 'officer', path: '/profiles/0' }),
    )
  })

  it('includes the parsed rules structure and its source revision', () => {
    const compiled = compileCanonicalRuleDocuments(
      [
        {
          id: 'core',
          slug: 'core-rules',
          title: 'Core Rules',
          sections: [],
        },
      ],
      'summaries-revision',
    )

    expect(compiled).toEqual([
      expect.objectContaining({
        id: 'core',
        provenance: { summaries: { revision: 'summaries-revision' } },
      }),
    ])
  })

  it('compiles reference detachments beside datasheets and rules', () => {
    const loaded = bookOf({
      selectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          categoryLinks: categories('Faction: Test catalogue'),
        },
      ],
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
                  id: 'vanguard',
                  name: 'Vanguard',
                  type: 'upgrade',
                  rules: [{ id: 'shadow', name: 'Shadow Masters', description: 'Remain concealed.' }],
                },
              ],
            },
          ],
        },
      ],
    })
    const rules = {
      attribution: 'Community data',
      factionKeys: new Map(),
      factionNames: new Map(),
      detachmentReferences: new Map([
        ['test-catalogue', new Map([['vanguard', { enhancements: 0, upgrades: 0, stratagems: 0, points: 1, dispositions: [] }]])],
      ]),
      detachmentDetails: new Map([
        [
          'test-catalogue',
          new Map([
            [
              'vanguard',
              {
                id: 'vanguard',
                name: 'Vanguard',
                points: 1,
                dispositions: [],
                rules: [],
                enhancements: [],
                upgrades: [],
                stratagems: [],
              },
            ],
          ]),
        ],
      ]),
      dispositions: new Map(),
      ruleDocuments: [],
    } as Partial<LoadedRules> as LoadedRules

    expect(compileCanonicalCatalogue(loaded, { ...revisions, rules: 'rules-revision' }, rules).detachments).toEqual([
      expect.objectContaining({
        catalogueId: 'cat',
        faction: 'Test catalogue',
        slug: 'vanguard',
        rules: [{ bsdataId: 'shadow', name: 'Shadow Masters', description: 'Remain concealed.' }],
        provenance: {
          definitions: { revision: 'definitions-revision', detachmentId: 'vanguard' },
          datacards: { revision: 'datacards-revision' },
        },
      }),
    ])
  })

  it('pauses before each datasheet so other work can run between them', () => {
    const loaded = catalogue([squad, { ...squad, id: 'veterans', name: 'Veterans' }])
    expect([...canonicalCatalogueSteps(loaded, revisions)]).toHaveLength(2)
  })

  it('compiles the same catalogue when run between other work', async () => {
    const loaded = catalogue()
    expect(await completeStepsCooperatively(canonicalCatalogueSteps(loaded, revisions))).toEqual(
      compileCanonicalCatalogue(loaded, revisions),
    )
  })

  it('runs cheap steps together instead of one per event-loop turn', async () => {
    let turns = 0
    let counting = true
    const count = () => {
      if (!counting) return
      turns++
      setImmediate(count)
    }
    setImmediate(count)
    function* cheap() {
      for (let index = 0; index < 1000; index++) yield
      return 'done'
    }
    expect(await completeStepsCooperatively(cheap())).toBe('done')
    counting = false
    expect(turns).toBeLessThan(10)
  })

  it('lets other work in once a slice has used its time', async () => {
    let now = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 25))
    const order: string[] = []
    function* slow() {
      yield
      order.push('first')
      yield
      order.push('second')
    }
    try {
      const pending = completeStepsCooperatively(slow())
      setImmediate(() => order.push('other request'))
      await pending
    } finally {
      clock.mockRestore()
    }
    expect(order).toEqual(['first', 'other request', 'second'])
  })

  it('is deterministic for the same source snapshot', () => {
    const loaded = catalogue()
    expect(compileCanonicalCatalogue(loaded, revisions)).toEqual(compileCanonicalCatalogue(loaded, revisions))
  })

  it('compiles an installed legacy snapshot when its canonical projection is absent', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-legacy-'))
    try {
      fs.writeFileSync(path.join(root, 'revision.json'), `${JSON.stringify(revisions)}\n`)

      expect(compileCanonicalCatalogueFromSnapshot(catalogue(), null, root)).toMatchObject({
        revisions,
        datasheets: [expect.objectContaining({ name: 'Squad' })],
      })
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it.each([
    {
      scenario: 'uses a current local projection',
      localRevision: 'definitions-revision',
      compilerVersion: CANONICAL_CATALOGUE_COMPILER_VERSION,
      expected: 101,
    },
    {
      scenario: 'ignores a local projection from another snapshot',
      localRevision: 'older-revision',
      compilerVersion: CANONICAL_CATALOGUE_COMPILER_VERSION,
      expected: 100,
    },
    {
      scenario: 'ignores a local projection from an older compiler',
      localRevision: 'definitions-revision',
      compilerVersion: 2,
      expected: 100,
    },
    {
      scenario: 'ignores a local projection in a local test run',
      localRevision: 'definitions-revision',
      compilerVersion: CANONICAL_CATALOGUE_COMPILER_VERSION,
      testMode: 'true',
      expected: 100,
    },
  ])('$scenario', ({ localRevision, compilerVersion, testMode = 'false', expected }) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-local-'))
    const localFile = path.join(root, 'working.json')
    try {
      const packaged = compileCanonicalCatalogue(catalogue(), revisions)
      const working = {
        ...packaged,
        compilerVersion,
        revisions: { ...packaged.revisions, definitions: localRevision },
        datasheets: packaged.datasheets.map((sheet) => ({ ...sheet, points: 101 })),
      }
      fs.mkdirSync(path.join(root, 'canonical'))
      fs.writeFileSync(path.join(root, 'revision.json'), JSON.stringify(revisions))
      fs.writeFileSync(path.join(root, 'canonical', 'catalogue.json'), JSON.stringify(packaged))
      fs.writeFileSync(localFile, JSON.stringify(working))
      vi.stubEnv('PRAETORIUM_LOCAL_DEV', 'true')
      vi.stubEnv('LOCAL_TEST_MODE', testMode)
      vi.stubEnv('LOCAL_CANONICAL_FILE', localFile)

      expect(
        referenceCatalogue(
          root,
          () => null,
          () => null,
        )?.datasheets[0]?.points,
      ).toBe(expected)
    } finally {
      vi.unstubAllEnvs()
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it.each(['[1,3]', 'Your 1st To 3rd Units Cost'])('labels a packaged copy tier %s without recompiling its sources', (copies) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-copy-label-'))
    try {
      const packaged = compileCanonicalCatalogue(catalogue(), revisions)
      packaged.datasheets[0]!.costs = [{ models: '1', cost: '70', keyword: null, faction: null, detachment: null, copies }]
      fs.mkdirSync(path.join(root, 'canonical'))
      fs.writeFileSync(path.join(root, 'canonical', 'catalogue.json'), JSON.stringify(packaged))
      vi.stubEnv('PRAETORIUM_LOCAL_DEV', 'false')

      expect(
        referenceCatalogue(
          root,
          () => null,
          () => null,
        )?.datasheets[0]?.costs[0]?.copies,
      ).toBe('Your 1st To 3rd Units Cost')
    } finally {
      vi.unstubAllEnvs()
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('recompiles an older packaged catalogue that names a retired source from its verified sources in production', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-compiler-'))
    try {
      const source = catalogue()
      const packaged = compileCanonicalCatalogue(source, revisions)
      fs.mkdirSync(path.join(root, 'canonical'))
      fs.writeFileSync(path.join(root, 'revision.json'), JSON.stringify(revisions))
      fs.writeFileSync(
        path.join(root, 'canonical', 'catalogue.json'),
        JSON.stringify({
          ...packaged,
          compilerVersion: 2,
          datasheets: packaged.datasheets.map((sheet) => ({
            ...sheet,
            points: 999,
            provenance: {
              ...sheet.provenance,
              fields: { ...sheet.provenance.fields, identity: { sources: ['marineCodex'], strategy: 'single-source' } },
            },
          })),
        }),
      )
      vi.stubEnv('PRAETORIUM_LOCAL_DEV', 'false')
      const result = referenceCatalogue(
        root,
        () => source,
        () => null,
      )
      expect({ compilerVersion: result?.compilerVersion, points: result?.datasheets[0]?.points }).toEqual({
        compilerVersion: CANONICAL_CATALOGUE_COMPILER_VERSION,
        points: 100,
      })
    } finally {
      vi.unstubAllEnvs()
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it.each([3, 12, 13, 14, 15, 66, 68, 69, 70, 71, 72, 73])(
    'keeps compiler %s artifacts readable for audits while serving recompiles them',
    (compilerVersion) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-previous-'))
      try {
        const file = path.join(root, 'canonical', 'catalogue.json')
        fs.mkdirSync(path.dirname(file))
        fs.writeFileSync(file, JSON.stringify({ ...compileCanonicalCatalogue(catalogue(), revisions), compilerVersion }))
        expect(readCanonicalCatalogue(file).compilerVersion).toBe(compilerVersion)
        expect(loadCanonicalCatalogue(root)).toBeNull()
      } finally {
        fs.rmSync(root, { recursive: true, force: true })
      }
    },
  )

  it('keeps the VS Data unit a datasheet is, and the VS Data ability of each ability, through the packaged copy', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-vs-ids-'))
    try {
      const packaged = compileCanonicalCatalogue(withVsSquad(), revisions)
      const sheet = packaged.datasheets[0]!
      sheet.abilities = [{ id: 'vs-ability', name: 'Hold Fast', description: null, kind: 'datasheet', vsDataId: 'host.squad.hold-fast' }]
      fs.mkdirSync(path.join(root, 'canonical'))
      fs.writeFileSync(path.join(root, 'canonical', 'catalogue.json'), JSON.stringify(packaged))
      const loaded = loadCanonicalCatalogue(root)?.datasheets[0]

      expect({ unit: loaded?.vsUnitId, ability: loaded?.abilities[0]?.vsDataId }).toEqual({
        unit: 'host.squad',
        ability: 'host.squad.hold-fast',
      })
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('falls back when a snapshot carries a newer canonical format', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-format-'))
    try {
      fs.mkdirSync(path.join(root, 'canonical'))
      fs.writeFileSync(path.join(root, 'canonical', 'catalogue.json'), '{"format":"praetorium.canonical-catalogue.v2"}\n')

      expect(loadCanonicalCatalogue(root)).toBeNull()
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects a malformed catalogue in the supported format', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-format-'))
    try {
      fs.mkdirSync(path.join(root, 'canonical'))
      fs.writeFileSync(
        path.join(root, 'canonical', 'catalogue.json'),
        `${JSON.stringify({ format: CANONICAL_CATALOGUE_FORMAT, compilerVersion: CANONICAL_CATALOGUE_COMPILER_VERSION })}\n`,
      )

      expect(() => loadCanonicalCatalogue(root)).toThrow()
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it.each([
    {
      scenario: 'a datasheet joined to its card by name',
      loaded: catalogue,
      revisions,
      provenance: {
        definitions: { revision: 'definitions-revision', entryId: 'squad' },
        datacards: { revision: 'datacards-revision', resolution: 'normalized-name' },
      },
      issue: { kind: 'source-name-fallback', severity: 'notice', message: 'Squad joins Game Datacards by normalized name' },
    },
    {
      scenario: 'a datasheet joined to its card, from a snapshot that names no source revisions',
      loaded: catalogue,
      revisions: {},
      provenance: {
        definitions: { revision: 'test-revision', entryId: 'squad' },
        datacards: { revision: 'unknown', resolution: 'normalized-name' },
      },
      issue: { kind: 'source-name-fallback', severity: 'notice', message: 'Squad joins Game Datacards by normalized name' },
    },
    {
      scenario: 'a datasheet no card matches',
      loaded: () => bookOf({ selectionEntries: [squad] }),
      revisions,
      provenance: { definitions: { revision: 'definitions-revision', entryId: 'squad' }, datacards: null },
      issue: { kind: 'missing-source-record', severity: 'warning', message: 'Squad has no matching Game Datacards record' },
    },
  ])('records where $scenario comes from', ({ loaded, revisions: given, provenance, issue }) => {
    const compiled = compileCanonicalCatalogue(loaded(), given)
    const { definitions, datacards } = compiled.datasheets[0]!.provenance

    expect({ definitions, datacards, issues: compiled.issues.filter((entry) => entry.path === '/provenance/datacards') }).toEqual({
      ...provenance,
      issues: [{ ...issue, catalogueId: 'cat', entryId: 'squad', path: '/provenance/datacards' }],
    })
  })

  it.each([
    { models: '1', strategy: 'sources-agree', conflicts: [] },
    {
      models: '5',
      strategy: 'source-priority',
      conflicts: [
        {
          kind: 'source-field-conflict',
          severity: 'warning',
          catalogueId: 'cat',
          entryId: 'squad',
          path: '/points',
          message: 'Squad uses Game Datacards 90 points for reference display over BSData 100',
        },
      ],
    },
  ])('shows a card’s only price, for $models models, and says how it compares with the unit’s price', ({ models, strategy, conflicts }) => {
    // The card's price replaces BSData's 100 for the one-model unit only where its row prices that size.
    const loaded = catalogue()
    loaded.factionContents
      .get('test-catalogue')!
      .datasheetDetails.set('Squad', card({ points: [{ models, cost: '90', keyword: null, faction: null, detachment: null }] }))
    const compiled = compileCanonicalCatalogue(loaded, revisions)
    const sheet = compiled.datasheets[0]!

    expect({
      points: sheet.points,
      resolution: sheet.provenance.fields.points,
      conflicts: compiled.issues.filter((entry) => entry.kind === 'source-field-conflict'),
    }).toEqual({ points: 90, resolution: { sources: ['definitions', 'datacards'], strategy }, conflicts })
  })

  it('reports unclassified characteristics of unit and weapon profiles only, with what they are named', () => {
    const officer = bookOf({
      selectionEntries: [
        {
          id: 'officer',
          name: 'Officer',
          type: 'unit',
          profiles: [{ id: 'orders', name: 'Take Aim', typeName: 'Orders', characteristics: [{ name: 'Orders', $text: 'Rule' }] }],
        },
      ],
    })

    expect({
      officer: compileCanonicalCatalogue(officer, revisions).issues.filter((entry) => entry.path.startsWith('/profiles')),
      squad: compileCanonicalCatalogue(catalogue(), revisions).issues.filter((entry) => entry.path.startsWith('/profiles')),
    }).toEqual({
      officer: [
        {
          kind: 'unclassified-profile',
          severity: 'warning',
          catalogueId: 'cat',
          entryId: 'officer',
          path: '/profiles/0',
          message: 'Officer has an unclassified profile type named Orders',
        },
      ],
      squad: [
        {
          kind: 'unclassified-characteristic',
          severity: 'warning',
          catalogueId: 'cat',
          entryId: 'squad',
          path: '/profiles/0/values/1',
          message: 'Squad has an unclassified Unit characteristic named Future stat',
        },
      ],
    })
  })

  it('orders datasheets, issues and source revisions the same whatever order the sources give them in', () => {
    const veterans: SelectionEntry = {
      id: 'veterans',
      name: 'Veterans',
      type: 'unit',
      costs: points(100),
      categoryLinks: categories('Infantry'),
    }
    const compiled = compileCanonicalCatalogue(catalogue([veterans, squad]), { summaries: 'summaries-revision', ...revisions })

    expect({
      revisions: Object.keys(compiled.revisions),
      datasheets: compiled.datasheets.map((sheet) => sheet.name),
      issues: compiled.issues.map((entry) => `${entry.entryId} ${entry.path}`),
    }).toEqual({
      revisions: ['datacards', 'definitions', 'summaries'],
      datasheets: ['Squad', 'Veterans'],
      issues: ['squad /profiles/0/values/1', 'squad /provenance/datacards', 'veterans /provenance/datacards'],
    })
  })

  it('compiles reference detachments in name order, and none without rules', () => {
    const detachment = (id: string, name: string) => ({ id, name, type: 'upgrade' as const })
    const loaded = bookOf({
      selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit', categoryLinks: categories('Faction: Test catalogue') }],
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'choices',
              name: 'Detachment',
              selectionEntries: [detachment('vanguard', 'Vanguard'), detachment('spearhead', 'Spearhead')],
            },
          ],
        },
      ],
    })
    const reference = { enhancements: 0, upgrades: 0, stratagems: 0, points: 1, dispositions: [] }
    const detail = (id: string, name: string) => ({
      id,
      name,
      points: 1,
      dispositions: [],
      rules: [],
      enhancements: [],
      upgrades: [],
      stratagems: [],
    })
    const rules = {
      factionKeys: new Map(),
      factionNames: new Map(),
      detachmentReferences: new Map([
        [
          'test-catalogue',
          new Map([
            ['vanguard', reference],
            ['spearhead', reference],
          ]),
        ],
      ]),
      detachmentDetails: new Map([
        [
          'test-catalogue',
          new Map([
            ['vanguard', detail('vanguard', 'Vanguard')],
            ['spearhead', detail('spearhead', 'Spearhead')],
          ]),
        ],
      ]),
      dispositions: new Map(),
      ruleDocuments: [],
    } as Partial<LoadedRules> as LoadedRules

    expect({
      withRules: compileCanonicalCatalogue(loaded, {}, rules).detachments.map(({ name, provenance }) => ({ name, provenance })),
      withoutRules: compileCanonicalCatalogue(loaded, {}).detachments,
    }).toEqual({
      withRules: [
        {
          name: 'Spearhead',
          provenance: { definitions: { revision: 'test-revision', detachmentId: 'spearhead' }, datacards: { revision: 'unknown' } },
        },
        {
          name: 'Vanguard',
          provenance: { definitions: { revision: 'test-revision', detachmentId: 'vanguard' }, datacards: { revision: 'unknown' } },
        },
      ],
      withoutRules: [],
    })
  })

  it('recompiles a packaged catalogue built with rules from its sources, without the rules revision', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-rules-'))
    try {
      const source = catalogue()
      const packaged = compileCanonicalCatalogue(source, { ...revisions, rules: 'rules-revision' })
      fs.mkdirSync(path.join(root, 'canonical'))
      fs.writeFileSync(path.join(root, 'revision.json'), JSON.stringify({ ...revisions, rules: 'rules-revision' }))
      fs.writeFileSync(
        path.join(root, 'canonical', 'catalogue.json'),
        JSON.stringify({ ...packaged, datasheets: packaged.datasheets.map((sheet) => ({ ...sheet, points: 999 })) }),
      )
      vi.stubEnv('PRAETORIUM_LOCAL_DEV', 'false')
      const served = referenceCatalogue(
        root,
        () => source,
        () => null,
      )

      expect({ revisions: served?.revisions, points: served?.datasheets[0]?.points }).toEqual({ revisions, points: 100 })
    } finally {
      vi.unstubAllEnvs()
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('serves no reference catalogue from a snapshot that packages none and has no sources', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-empty-'))
    try {
      vi.stubEnv('PRAETORIUM_LOCAL_DEV', 'false')
      expect(
        referenceCatalogue(
          root,
          () => null,
          () => null,
        ),
      ).toBeNull()
    } finally {
      vi.unstubAllEnvs()
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('writing a snapshot’s canonical catalogue', () => {
  it('writes the compiled catalogue where the snapshot packages it, and reads back the same', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-write-'))
    try {
      fs.mkdirSync(path.join(root, 'definitions'))
      fs.writeFileSync(path.join(root, 'definitions', 'system.json'), JSON.stringify(system))
      fs.writeFileSync(path.join(root, 'revision.json'), JSON.stringify({ definitions: 'authored' }))
      const written = writeCanonicalCatalogue(root)

      expect({ revisions: written.revisions, read: loadCanonicalCatalogue(root) }).toEqual({
        revisions: { definitions: 'authored' },
        read: written,
      })
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('refuses a directory that holds no catalogue', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-write-empty-'))
    try {
      expect(() => writeCanonicalCatalogue(root)).toThrow('catalogue data is unavailable')
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('packaged edition catalogues', () => {
  const packagedEditions = (catalogues: Record<string, unknown>) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-edition-catalogues-'))
    fs.mkdirSync(path.join(root, 'canonical'))
    fs.writeFileSync(path.join(root, 'canonical', 'editions.json'), JSON.stringify({ catalogues }))
    return root
  }

  it('reads each compiled edition under the key it was written with', () => {
    const compiled = compileCanonicalCatalogue(catalogue(), revisions)
    const root = packagedEditions({ 'codex:': compiled })
    try {
      expect(loadEditionCanonicalCatalogue(root, 'codex:')).not.toBeNull()
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('leaves out an edition compiled by another compiler, so it is compiled again', () => {
    const compiled = compileCanonicalCatalogue(catalogue(), revisions)
    const root = packagedEditions({ 'codex:': { ...compiled, compilerVersion: 2 }, 'base:marines': compiled })
    try {
      expect(['codex:', 'base:marines'].map((key) => loadEditionCanonicalCatalogue(root, key) !== null)).toEqual([false, true])
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it.each([
    ['a key it does not hold', { catalogues: {} }],
    ['no catalogues at all', {}],
  ])('reads nothing from an editions file with %s', (_, packaged) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-edition-catalogues-'))
    try {
      fs.mkdirSync(path.join(root, 'canonical'))
      fs.writeFileSync(path.join(root, 'canonical', 'editions.json'), JSON.stringify(packaged))
      expect(loadEditionCanonicalCatalogue(root, 'codex:')).toBeNull()
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('reads nothing from a snapshot that packages no editions', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-edition-catalogues-'))
    try {
      expect(loadEditionCanonicalCatalogue(root, 'codex:')).toBeNull()
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('a datasheet’s loadout from VS Data', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  /** The Squad with VS Data's models, its Sergeant carrying a pistol and a rifle and its Troopers a rifle, and the card given. */
  const loadoutOf = (details: Partial<DatasheetDetails>) => {
    const loaded = {
      ...catalogue(),
      vsRoster: vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            unit: { 'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [5] }) },
            model: {
              'host.squad.sergeant': record('Sergeant', {
                unit: 'host.squad',
                min: 1,
                max: 1,
                wargear: { 'host.squad.pistol': 1, 'host.squad.rifle': 1 },
              }),
              'host.squad.trooper': record('Trooper', { unit: 'host.squad', min: 4, max: 4, wargear: { 'host.squad.rifle': 1 } }),
            },
            wargear: { 'host.squad.pistol': record('Bolt pistol', {}), 'host.squad.rifle': record('Rifle', {}) },
          },
        },
        { books: { cat: 'host' }, detachments: {}, units: { squad: 'host.squad' }, enhancements: {} },
        null,
        () => 'Squad',
      ),
    }
    loaded.factionContents.get('test-catalogue')!.datasheetDetails.set('Squad', card({ composition: ['1 Squad'], ...details }))
    return compileCanonicalCatalogue(loaded, revisions).datasheets[0]?.loadout
  }
  const VS_DATA = 'Sergeant: Bolt pistol and Rifle.\nTrooper: Rifle.'

  /** A card printing `loadout`, its items read by the cards' own reader. */
  const printing = (loadout: string) => ({ loadout, ...(loadoutItemsIn(loadout) ? { loadoutItems: loadoutItemsIn(loadout)! } : {}) })

  it('prints VS Data’s loadout, in the reference page’s words, where it holds every item the card prints', () => {
    expect(loadoutOf(printing('**Every model is equipped with:** rifle;\nbolt pistol.'))).toBe(VS_DATA)
  })

  it('prints VS Data’s loadout for a datasheet whose card prints none', () => {
    expect(loadoutOf({ loadout: null })).toBe(VS_DATA)
  })

  it('keeps the card’s loadout where it prints an item VS Data’s models do not carry', () => {
    const printed = 'Every model is equipped with: rifle;\nplasma gun.'
    expect(loadoutOf(printing(printed))).toBe(printed)
  })
})
