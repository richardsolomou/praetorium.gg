import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { bookOf, categories, points } from './catalogue.fixtures'
import {
  CANONICAL_CATALOGUE_COMPILER_VERSION,
  CANONICAL_CATALOGUE_FORMAT,
  canonicalCatalogueSteps,
  compileCanonicalCatalogue,
  completeStepsCooperatively,
  compileCanonicalRuleDocuments,
  loadCanonicalCatalogue,
  loadEditionCanonicalCatalogue,
  readCanonicalCatalogue,
  writeCanonicalCatalogue,
} from './canonicalCatalogue'
import type { FixtureEntry as SelectionEntry } from './catalogue.fixtures'
import type { LoadedRules } from '../shared/rules'
import { intercessorSquad, pickRecords, spaceMarines, squadPick, vsOnlyCatalogue, vsOnlySnapshot } from './vsOnly.fixtures'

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
  return bookOf({ selectionEntries })
}

describe('canonical catalogue', () => {
  it('compiles the datasheets of a rules version VS Data alone defines, every field from VS Data', () => {
    const compiled = compileCanonicalCatalogue(vsOnlyCatalogue(), { summaries: 'summaries-revision' })
    const sheet = compiled.datasheets[0]
    expect({
      datasheets: compiled.datasheets.map(({ catalogueId, id, name, slug }) => ({ catalogueId, id, name, slug })),
      costs: sheet?.costs.map(({ models, cost }) => `${models} ${cost}`),
      sources: [...new Set(Object.values(sheet?.provenance.fields ?? {}).flatMap((field) => field.sources))],
    }).toEqual({
      datasheets: [
        { catalogueId: spaceMarines.catalogueId, id: intercessorSquad.entryId, name: 'Intercessor Squad', slug: 'intercessor-squad' },
      ],
      costs: ['5 85', '10 170'],
      sources: ['summaries'],
    })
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
        // Without a VS Data record it lists no rules, never the catalogue's.
        rules: [],
      }),
    ])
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

  it.each([20, 25])('lets other work in once a slice has used its time, at %ims a step', async (step) => {
    let now = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += step))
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

  it.each([3, 12, 13, 14, 15, 66, 68, 69, 70, 71, 72, 73, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91])(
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
})

describe('writing a snapshot’s canonical catalogue', () => {
  it('writes the compiled catalogue where the snapshot packages it, and reads back the same', () => {
    const root = vsOnlySnapshot()
    try {
      const written = writeCanonicalCatalogue(root)

      expect({ revisions: written.revisions, read: loadCanonicalCatalogue(root) }).toEqual({
        revisions: { summaries: 'vs-only-fixture' },
        read: written,
      })
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('keeps the abilities a pick offers, which a page sets apart from those the unit always has', () => {
    const root = vsOnlySnapshot(pickRecords)
    try {
      writeCanonicalCatalogue(root)

      const abilities = loadCanonicalCatalogue(root)?.datasheets.flatMap((sheet) => sheet.abilities) ?? []
      expect(abilities.flatMap(({ vsDataId, offers }) => (offers ? [[vsDataId, offers]] : []))).toEqual([
        [squadPick.pick, squadPick.options],
      ])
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

  it('reads nothing from an editions file that holds no catalogues', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-edition-catalogues-'))
    try {
      fs.mkdirSync(path.join(root, 'canonical'))
      fs.writeFileSync(path.join(root, 'canonical', 'editions.json'), '{}')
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
