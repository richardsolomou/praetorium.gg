import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bookOf, detachmentWrapper } from './catalogue.fixtures'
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
import type { LoadedRules } from '../shared/rules'
import { intercessorSquad, pickRecords, spaceMarines, squadPick, vsOnlyCatalogue, vsOnlySnapshot } from './vsOnly.fixtures'

const revisions = { definitions: 'definitions-revision', datacards: 'datacards-revision' }

const directories: string[] = []
/** A snapshot directory removed once the test ends. */
const disposable = (root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-'))) => {
  directories.push(root)
  return root
}
/** A snapshot directory holding `text` as one of its canonical files. */
const packaged = (file: string, text: string) => {
  const root = disposable()
  fs.mkdirSync(path.join(root, 'canonical'))
  fs.writeFileSync(path.join(root, 'canonical', file), text)
  return root
}

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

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
      selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit' }],
      sharedSelectionEntries: [detachmentWrapper([{ id: 'vanguard', name: 'Vanguard' }])],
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
        rules: [],
      }),
    ])
  })

  it('compiles the same catalogue when run between other work', async () => {
    const compiled = await completeStepsCooperatively(canonicalCatalogueSteps(vsOnlyCatalogue(), revisions))
    expect(compiled.datasheets).toHaveLength(1)
    expect(compiled).toEqual(compileCanonicalCatalogue(vsOnlyCatalogue(), revisions))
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

  it.each([3, 12, 13, 14, 15, 66, 68, 69, 70, 71, 72, 73, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91])(
    'keeps compiler %s artifacts readable for audits while serving recompiles them',
    (compilerVersion) => {
      const root = packaged(
        'catalogue.json',
        JSON.stringify({ ...compileCanonicalCatalogue(vsOnlyCatalogue(), revisions), compilerVersion }),
      )
      expect(readCanonicalCatalogue(path.join(root, 'canonical', 'catalogue.json')).compilerVersion).toBe(compilerVersion)
      expect(loadCanonicalCatalogue(root)).toBeNull()
    },
  )

  it('falls back when a snapshot carries a newer canonical format', () => {
    expect(loadCanonicalCatalogue(packaged('catalogue.json', '{"format":"praetorium.canonical-catalogue.v2"}\n'))).toBeNull()
  })

  it('rejects a malformed catalogue in the supported format', () => {
    const root = packaged(
      'catalogue.json',
      JSON.stringify({ format: CANONICAL_CATALOGUE_FORMAT, compilerVersion: CANONICAL_CATALOGUE_COMPILER_VERSION }),
    )
    expect(() => loadCanonicalCatalogue(root)).toThrow()
  })
})

describe('writing a snapshot’s canonical catalogue', () => {
  it('writes the compiled catalogue where the snapshot packages it, and reads back the same', () => {
    const root = disposable(vsOnlySnapshot())
    const written = writeCanonicalCatalogue(root)

    expect({ revisions: written.revisions, read: loadCanonicalCatalogue(root) }).toEqual({
      revisions: { summaries: 'vs-only-fixture' },
      read: written,
    })
  })

  it('keeps the abilities a pick offers, which a page sets apart from those the unit always has', () => {
    const root = disposable(vsOnlySnapshot(pickRecords))
    writeCanonicalCatalogue(root)

    const abilities = loadCanonicalCatalogue(root)?.datasheets.flatMap((sheet) => sheet.abilities) ?? []
    expect(abilities.flatMap(({ vsDataId, offers }) => (offers ? [[vsDataId, offers]] : []))).toEqual([[squadPick.pick, squadPick.options]])
  })

  it('refuses a directory that holds no catalogue', () => {
    expect(() => writeCanonicalCatalogue(disposable())).toThrow('catalogue data is unavailable')
  })
})

describe('packaged edition catalogues', () => {
  const packagedEditions = (catalogues: Record<string, unknown>) => packaged('editions.json', JSON.stringify({ catalogues }))

  it('reads each compiled edition under the key it was written with', () => {
    const compiled = compileCanonicalCatalogue(vsOnlyCatalogue(), revisions)
    expect(loadEditionCanonicalCatalogue(packagedEditions({ 'codex:': compiled }), 'codex:')).toEqual(compiled)
  })

  it('leaves out an edition compiled by another compiler, so it is compiled again', () => {
    const compiled = compileCanonicalCatalogue(vsOnlyCatalogue(), revisions)
    const root = packagedEditions({ 'codex:': { ...compiled, compilerVersion: 2 }, 'base:marines': compiled })
    expect(['codex:', 'base:marines'].map((key) => loadEditionCanonicalCatalogue(root, key) !== null)).toEqual([false, true])
  })

  it('reads nothing from an editions file that holds no catalogues', () => {
    expect(loadEditionCanonicalCatalogue(packaged('editions.json', '{}'), 'codex:')).toBeNull()
  })

  it('reads nothing from a snapshot that packages no editions', () => {
    expect(loadEditionCanonicalCatalogue(disposable(), 'codex:')).toBeNull()
  })
})
