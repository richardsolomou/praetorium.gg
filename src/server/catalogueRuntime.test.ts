import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readCatalogueRuntime, type RuntimeConstruction, type RuntimeStartup } from './catalogueRuntime'
import { writeCatalogueRuntime } from '../../scripts/lib/catalogueRuntime'
import { system } from './catalogue.fixtures'
import { catalogueEditionLoaders } from './catalogueEditions'
import { loadCatalogue } from './catalogueIndex'
import { unitSummaries, unitsIn } from '../shared/cataloguePicker'
import { pickerUnitsFor } from '../shared/pickerUnits'
import { completeSteps } from '../shared/steps'
import { calculateRosterPrice } from '../shared/pricing'
import { compileCanonicalCatalogue } from './canonicalCatalogue'
import { prepareCatalogueRuntime } from '../../scripts/lib/catalogueRuntimeCache'
import { isFull } from './referenceLookups'
import { referenceCorpusFor, versionRecords } from './referenceCorpus'
import { vsDecidedRoster } from '../shared/vsDataShell'

/** Whether the mocked VS Data release files the authored unit's shell as partly matched, so each load decides whether it holds. */
const mockShell = vi.hoisted(() => ({ partial: false }))

// Every rules version the directory composes reads a VS Data release that defines its authored unit, as every rules
// version the service composes has one (`materializeSummaries`); the frozen ID maps hold no fixture's entry IDs.
vi.mock('./vsDataPoints', async (importOriginal) => {
  const original = await importOriginal<typeof import('./vsDataPoints')>()
  const { vsRosterData } = await import('../shared/vsDataLegality')
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const roster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { army: record('Army', {}) },
        unit: { 'army.unit': record('Authored unit', { faction: 'army', keywords: [], sizes: [1] }) },
        model: { 'army.unit.model': record('Authored unit', { unit: 'army.unit', min: 1, max: 1, wargear: {} }) },
      },
    },
    { books: { army: 'army' }, detachments: {}, units: { unit: 'army.unit' }, enhancements: {} },
    null,
    (entryId) => (entryId === 'unit' ? 'Authored unit' : undefined),
  )
  return {
    ...original,
    vsRosterDefinitionsIn: (_directory: string, _nameOf: unknown, editionId?: string) => ({
      ...roster,
      rulesVersion: editionId ?? 'current',
      ...(mockShell.partial ? { shell: { unit: {} }, partialShell: { unit: true } } : {}),
    }),
  }
})

let directory: string
let output: string
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-runtime-'))
  output = path.join(directory, 'runtime')
  fs.mkdirSync(path.join(directory, 'definitions'))
  fs.writeFileSync(path.join(directory, 'definitions', 'system.json'), JSON.stringify(system))
  fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify({ definitions: 'authored-test' }))
})
afterEach(() => {
  mockShell.partial = false
  vi.restoreAllMocks()
  fs.rmSync(directory, { recursive: true, force: true })
})

it('reads prepared reference data without retaining construction data', () => {
  writeCatalogueRuntime(directory, output)
  const runtime = readCatalogueRuntime(directory, output)
  expect(runtime.read('startup')).toMatchObject({ factions: { factions: [] }, canonical: { datasheets: [] }, combatUnits: [] })
})

it('rejects prepared data from a different source revision', () => {
  writeCatalogueRuntime(directory, output)
  fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify({ definitions: 'changed' }))
  expect(() => readCatalogueRuntime(directory, output)).toThrow('does not match')
})

it('rejects altered generated JSON before reading its records', () => {
  writeCatalogueRuntime(directory, output)
  const runtime = readCatalogueRuntime(directory, output)
  const file = path.join(output, 'startup.json')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('datasheets', 'datasheett'))
  expect(() => runtime.read('startup')).toThrow('verification failed')
})

it('rejects a runtime file whose size differs from its manifest', () => {
  writeCatalogueRuntime(directory, output)
  const runtime = readCatalogueRuntime(directory, output)
  fs.appendFileSync(path.join(output, 'startup.json'), ' ')
  expect(() => runtime.read('startup')).toThrow('verification failed')
})

it.each(['composition.json', 'reference-policy.json'])('rejects runtime data after changing %s', (file) => {
  writeCatalogueRuntime(directory, output)
  fs.writeFileSync(path.join(directory, file), '{}')
  expect(() => readCatalogueRuntime(directory, output)).toThrow('does not match')
})

it('fails closed when the prepared startup file is missing', () => {
  writeCatalogueRuntime(directory, output)
  const runtime = readCatalogueRuntime(directory, output)
  fs.unlinkSync(path.join(output, 'startup.json'))
  expect(() => runtime.read('startup')).toThrow()
})

it('rejects an unknown runtime format', () => {
  writeCatalogueRuntime(directory, output)
  const file = path.join(output, 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...manifest, format: 'future' }))
  expect(() => readCatalogueRuntime(directory, output)).toThrow()
})

it('leaves the verified source snapshot untouched', () => {
  const files = fs.readdirSync(directory)
  writeCatalogueRuntime(directory, output)
  expect(fs.readdirSync(directory).filter((name) => name !== 'runtime')).toEqual(files)
})

function withEditions(defaultEdition = false, sharedOptions = false) {
  const army = {
    catalogue: {
      id: 'army',
      name: 'Army',
      gameSystemId: 'gs',
      selectionEntries: [
        {
          id: 'unit',
          name: 'Authored unit',
          type: 'unit',
          costs: [{ name: 'pts', typeId: 'cost-pts', value: 10 }],
          selectionEntryGroups: [
            {
              id: 'options',
              selectionEntries: [
                { id: 'local', name: 'Upgrade', type: 'upgrade', costs: [{ name: 'pts', typeId: 'cost-pts', value: 15 }] },
              ],
            },
          ],
        },
      ],
    },
  }
  fs.writeFileSync(path.join(directory, 'definitions', 'army.json'), JSON.stringify(army))
  fs.writeFileSync(
    path.join(directory, 'definitions', 'unrelated.json'),
    JSON.stringify({
      catalogue: { id: 'unrelated', name: 'Unrelated', selectionEntries: [{ id: 'old', name: 'Upgrade', type: 'upgrade' }] },
    }),
  )
  if (sharedOptions)
    fs.writeFileSync(
      path.join(directory, 'definitions', 'zz-support.json'),
      JSON.stringify({
        catalogue: {
          id: 'support',
          name: 'Support',
          library: true,
          sharedSelectionEntryGroups: [
            {
              id: 'options',
              selectionEntries: [{ id: 'old', name: 'Upgrade', type: 'upgrade', costs: [{ name: 'pts', typeId: 'cost-pts', value: 15 }] }],
            },
          ],
        },
      }),
    )
  const editions = [1, 2, 3].map((number) => ({
    edition: {
      id: `version-${number}`,
      name: `Version ${number}`,
      status: 'released',
      default: defaultEdition && number === 1,
      catalogueIds: ['army'],
      releases: [{ at: 1, status: 'released' }],
    },
    sources: {},
    overlays: [],
  }))
  fs.writeFileSync(
    path.join(directory, 'composition.json'),
    JSON.stringify({ format: 'praetorium.catalogue-composition.v1', overlays: [], editions }),
  )
  for (const { edition } of editions) {
    const target = path.join(directory, 'editions', edition.id)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.cpSync(path.join(directory, 'definitions'), path.join(target, 'definitions'), { recursive: true })
    fs.copyFileSync(path.join(directory, 'revision.json'), path.join(target, 'revision.json'))
  }
  writeCatalogueRuntime(directory, output)
  return runtimeLoaders()
}

function runtimeLoaders() {
  const base = loadCatalogue(directory)!
  return catalogueEditionLoaders(
    directory,
    () => base,
    () => null,
    readCatalogueRuntime(directory, output),
  )
}

function replaceRuntimeFile(key: string, content: string) {
  fs.writeFileSync(path.join(output, `${key}.json`), content)
  const manifestFile = path.join(output, 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
  manifest.files[key] = { bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex') }
  fs.writeFileSync(manifestFile, JSON.stringify(manifest))
}

const constructionLists = (versions: ReturnType<typeof runtimeLoaders>) =>
  ['army', 'version-1~army'].map((id) => {
    const loaded = versions.catalogueFor(id)!
    return [unitSummaries(loaded, id, { factionCards: true, nonMatchedPlay: true }).get(), pickerUnitsFor(loaded, null, id, '')]
  })

it('lists construction summaries from the compiled runtime', () => {
  withEditions()
  const table = JSON.parse(fs.readFileSync(path.join(output, 'construction.json'), 'utf8')) as RuntimeConstruction
  replaceRuntimeFile('construction', JSON.stringify({ ...table, rows: table.rows.map((row) => ({ ...row, points: 999 })) }))
  const versions = runtimeLoaders()
  completeSteps(versions.construction())
  expect(
    constructionLists(versions)
      .flat(2)
      .map((unit) => unit.points),
  ).toEqual([999, 999, 999, 999])
})

it("takes each partly matched datasheet's decision from the compiled runtime instead of deciding it again", () => {
  mockShell.partial = true
  withEditions()
  const kept = { unit: true }
  expect(JSON.parse(fs.readFileSync(path.join(output, 'shells.json'), 'utf8'))).toEqual({
    base: kept,
    editions: { 'version-1': kept, 'version-2': kept, 'version-3': kept },
  })
  // Deciding it again would keep the shell, as the compile did.
  replaceRuntimeFile('shells', JSON.stringify({ base: kept, editions: { 'version-1': kept, 'version-2': { unit: false } } }))
  const versions = runtimeLoaders()
  expect(
    ['version-1~army', 'version-2~army', 'version-3~army'].map((id) =>
      Object.keys(vsDecidedRoster(versions.catalogueFor(id)!)?.shell ?? {}),
    ),
  ).toEqual([['unit'], [], ['unit']])
})

it('recompiles version 12 packages when preparing the base and edition runtime', async () => {
  withEditions()
  const previous = readCatalogueRuntime(directory, output)
  const stale = (catalogue: ReturnType<typeof compileCanonicalCatalogue>) => ({
    ...catalogue,
    compilerVersion: 12,
    datasheets: catalogue.datasheets.map((sheet) => ({ ...sheet, name: 'Stale unit' })),
  })
  fs.mkdirSync(path.join(directory, 'canonical'))
  fs.writeFileSync(
    path.join(directory, 'canonical', 'catalogue.json'),
    JSON.stringify(stale(compileCanonicalCatalogue(loadCatalogue(directory)!, { definitions: 'authored-test' }))),
  )
  fs.writeFileSync(
    path.join(directory, 'canonical', 'editions.json'),
    JSON.stringify({ catalogues: { 'version-1:': stale(previous.read('version-1.canonical')) } }),
  )
  await prepareCatalogueRuntime(directory, output, null, 'runtime-test', undefined, {
    has: async () => false,
    download: async () => false,
    upload: async () => undefined,
  })
  const prepared = readCatalogueRuntime(directory, output)
  expect([
    prepared
      .read('startup')
      .canonical.datasheets.filter(isFull)
      .find((sheet) => sheet.catalogueId === 'army')?.name,
    prepared.read('version-1.canonical').datasheets[0]?.name,
  ]).toEqual(['Authored unit', 'Authored unit'])
})

it('preserves complete source context for edition construction', () => {
  const versions = withEditions()
  expect([...versions.catalogueFor('version-1~army')!.index.catalogues.keys()]).toEqual(['version-1~army', 'gs', 'version-1~unrelated'])
})

it('preserves source prices after loading an edition on demand', () => {
  const versions = withEditions()
  expect(unitsIn(versions.catalogueFor('version-1~army')!, 'version-1~army', '').map((unit) => unit.points)).toEqual([10])
})

it('preserves source ownership when a shared option group is defined outside declared imports', () => {
  const versions = withEditions(false, true)
  expect(
    calculateRosterPrice(
      {
        catalogueId: 'version-1~army',
        detachmentIds: [],
        disposition: null,
        units: [{ entryId: 'unit', choices: { options: 'old' } }],
        limit: 1000,
      },
      versions.catalogueFor('version-1~army'),
      versions.rulesFor('version-1~army'),
    )?.points,
  ).toBe(25)
})

it('preserves a legacy book ID that also matches the current faction route', () => {
  const versions = withEditions(true)
  expect(versions.resolve('army')).toBe('army')
})

it("shares a default version's records with the combined reference and keeps only lookups of any other's", () => {
  withEditions(true)
  const runtime = readCatalogueRuntime(directory, output)
  const held = (catalogueId: string) => runtime.read('startup').canonical.datasheets.find((sheet) => sheet.catalogueId === catalogueId)
  expect({
    shared: runtime.read('version-1.canonical').datasheets[0] === held('version-1~army'),
    older: Object.keys(held('version-2~army')!).toSorted(),
    own: runtime.read('version-2.canonical').datasheets[0]?.name,
  }).toEqual({ shared: true, older: ['catalogueId', 'faction', 'id', 'lookup', 'referenceRoute'], own: 'Authored unit' })
})

it("builds the corpus from an older version's full records and reads them from its own runtime reference", () => {
  const versions = withEditions()
  const sources = { catalogue: () => null, rules: () => null }
  const corpus = referenceCorpusFor({
    ...sources,
    canonicalCatalogue: () => versions.servingCatalogue(null),
    fullCatalogue: () => versions.canonicalCatalogue(null),
    versionReference: versions.peekCanonical,
  })!
  expect({
    revision: corpus.revision,
    documents: corpus.documents.filter((document) => document.id.startsWith('datasheet:version-2~army:')).length,
    records: versionRecords(corpus, 'version-2~army').datasheets.map((sheet) => [sheet.catalogueId, sheet.name]),
  }).toEqual({
    revision: referenceCorpusFor({ ...sources, canonicalCatalogue: () => versions.canonicalCatalogue(null) })!.revision,
    documents: 1,
    records: [
      ['army', 'Authored unit'],
      ['version-2~army', 'Authored unit'],
    ],
  })
})

it.each([-1, 0.5, 999999])('rejects an invalid prepared reference index %s', (index) => {
  withEditions(true)
  const file = path.join(output, 'version-1.canonical.json')
  const reference = JSON.parse(fs.readFileSync(file, 'utf8'))
  replaceRuntimeFile('version-1.canonical', JSON.stringify({ ...reference, datasheets: [index] }))
  expect(() => readCatalogueRuntime(directory, output).read('version-1.canonical')).toThrow('invalid index')
})

it('unloads the least recently read version once more versions are loaded than the cap', () => {
  const versions = withEditions()
  const first = versions.catalogueFor('version-1~army')!
  const second = versions.catalogueFor('version-2~army')!
  versions.catalogueFor('version-1~army')
  versions.catalogueFor('version-3~army')
  expect({ first: versions.catalogueFor('version-1~army') === first, second: versions.catalogueFor('version-2~army') === second }).toEqual({
    first: true,
    second: false,
  })
})

it('retains a recently read reference version after another version is read', () => {
  const versions = withEditions()
  const first = versions.canonicalFor('version-1~army')
  versions.canonicalFor('version-2~army')
  versions.canonicalFor('version-1~army')
  versions.canonicalFor('version-3~army')
  fs.unlinkSync(path.join(output, 'version-1.canonical.json'))
  expect(versions.canonicalFor('version-1~army')).toBe(first)
})

it('keeps the most recently prepared reference versions up to the cap', () => {
  const versions = withEditions()
  versions.prepare()
  fs.rmSync(output, { recursive: true })
  expect([2, 3].map((number) => versions.canonicalFor(`version-${number}~army`)?.datasheets.length)).toEqual([1, 1])
})

it('restores the previous runtime when replacement publication fails', () => {
  writeCatalogueRuntime(directory, output)
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (to === output && !String(from).includes('.previous-')) throw new Error('Publication failed')
    rename(from, to)
  })
  expect(() => writeCatalogueRuntime(directory, output)).toThrow('Publication failed')
  expect(readCatalogueRuntime(directory, output).read('startup').canonical.datasheets).toEqual([])
})

it('does not read source definitions while preparing references, search and combat pickers', () => {
  const versions = withEditions()
  fs.rmSync(path.join(directory, 'definitions'), { recursive: true })
  fs.rmSync(path.join(directory, 'editions'), { recursive: true })
  expect([
    versions.factions()!.factions.length,
    versions.canonicalCatalogue(null)!.datasheets.length,
    versions.combatUnits().length,
    versions.searchIndex()!.datasheets.length,
  ]).toEqual([4, 4, 1, 1])
})

/** Loaders that read the compiled runtime alone: one that needs the catalogue throws, where the server would load it. */
const compiledOnly = () =>
  catalogueEditionLoaders(
    directory,
    () => {
      throw new Error('The catalogue was loaded')
    },
    () => null,
    readCatalogueRuntime(directory, output),
  )
const compiledStartup = () => JSON.parse(fs.readFileSync(path.join(output, 'startup.json'), 'utf8')) as RuntimeStartup
const unitNames = (shelves: RuntimeStartup['combatUnits']) => shelves.flatMap(({ units }) => units.map((unit) => unit.name))

it('serves the collection from the compiled runtime without loading the catalogue', () => {
  withEditions()
  const startup = compiledStartup()
  const renamed = startup.collectionUnits!.map((shelf) => ({
    ...shelf,
    units: shelf.units.map((unit) => ({ ...unit, name: `Compiled ${unit.name}` })),
  }))
  replaceRuntimeFile('startup', JSON.stringify({ ...startup, collectionUnits: renamed }))
  expect(unitNames(compiledOnly().collectionUnits())).toEqual(['Compiled Authored unit'])
})

it('fills the collection from the shelves of a runtime compiled before it carried one, without loading the catalogue', () => {
  withEditions()
  const { collectionUnits: _collectionUnits, ...older } = compiledStartup()
  replaceRuntimeFile('startup', JSON.stringify(older))
  expect(unitNames(compiledOnly().collectionUnits())).toEqual(['Authored unit'])
})
