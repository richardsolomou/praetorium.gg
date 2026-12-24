import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { readCatalogueRuntime, type RuntimeConstruction, type RuntimeStartup } from './catalogueRuntime'
import { writeCatalogueRuntime } from '../../scripts/lib/catalogueRuntime'
import { catalogueEditionLoaders } from './catalogueEditions'
import { loadCatalogue } from './catalogueIndex'
import { unitSummaries, unitsIn } from '../shared/cataloguePicker'
import { pickerUnitsFor } from '../shared/pickerUnits'
import { completeSteps } from '../shared/steps'
import { compileCanonicalCatalogue } from './canonicalCatalogue'
import { prepareCatalogueRuntime } from '../../scripts/lib/catalogueRuntimeCache'
import { isFull } from './referenceLookups'
import { referenceCorpusFor, versionRecords } from './referenceCorpus'
import { intercessorSquad, spaceMarines, vsOnlySnapshot } from './vsOnly.fixtures'

/** The fixture release every rules version reads (`vsOnlySnapshot`), written once for the file. */
const release = vi.hoisted(() => ({ directory: '' }))

// Every rules version the directory composes reads the fixture release's Space Marines under its own ID, as every rules
// version the service composes has a release (`materializeSummaries`).
vi.mock('./vsDataPoints', async (importOriginal) => {
  const original = await importOriginal<typeof import('./vsDataPoints')>()
  return {
    ...original,
    *vsRosterDefinitionsSteps(...args: Parameters<typeof original.vsRosterDefinitionsSteps>) {
      const [, nameOf, editionId, constructionIn] = args
      // A pick saved in an earlier version reads that version's own release, which these snapshots lack.
      if (!constructionIn) return yield* original.vsRosterDefinitionsSteps(...args)
      const roster = yield* original.vsRosterDefinitionsSteps(release.directory, nameOf)
      return roster && { ...roster, rulesVersion: editionId ?? roster.rulesVersion }
    },
    vsPointsIn: (_directory: string, nameOf: (entryId: string) => string | undefined) => original.vsPointsIn(release.directory, nameOf),
  }
})

const book = spaceMarines.catalogueId
const revision = { summaries: 'authored-test' }

let directory: string
let output: string
beforeAll(() => {
  release.directory = vsOnlySnapshot()
})
afterAll(() => fs.rmSync(release.directory, { recursive: true, force: true }))
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-runtime-'))
  output = path.join(directory, 'runtime')
  fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify(revision))
})
afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(directory, { recursive: true, force: true })
})

it('reads prepared reference data without retaining construction data', () => {
  writeCatalogueRuntime(directory, output)
  const runtime = readCatalogueRuntime(directory, output)
  expect(runtime.read('startup')).toMatchObject({
    factions: { factions: [{ id: book }] },
    canonical: { datasheets: [{ catalogueId: book, name: 'Intercessor Squad' }] },
    combatUnits: [{ catalogueId: book }],
  })
})

it('rejects prepared data from a different source revision', () => {
  writeCatalogueRuntime(directory, output)
  fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify({ summaries: 'changed' }))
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

/** Three rules versions of the Space Marines book, the first the default where `defaultEdition` is set. */
function withEditions(defaultEdition = false) {
  const editions = [1, 2, 3].map((number) => ({
    edition: {
      id: `version-${number}`,
      name: `Version ${number}`,
      status: 'released',
      default: defaultEdition && number === 1,
      catalogueIds: [book],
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
    fs.mkdirSync(target, { recursive: true })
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
  [book, `version-1~${book}`].map((id) => {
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
    JSON.stringify(stale(compileCanonicalCatalogue(loadCatalogue(directory)!, revision))),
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
      .find((sheet) => sheet.catalogueId === book)?.name,
    prepared.read('version-1.canonical').datasheets[0]?.name,
  ]).toEqual(['Intercessor Squad', 'Intercessor Squad'])
})

it("prices an edition loaded on demand by its VS Data release's points", () => {
  const versions = withEditions()
  const id = `version-1~${book}`
  expect(unitsIn(versions.catalogueFor(id)!, id, '').map((unit) => unit.points)).toEqual([85])
})

it("shares a default version's records with the combined reference and keeps only lookups of any other's", () => {
  withEditions(true)
  const runtime = readCatalogueRuntime(directory, output)
  const held = (catalogueId: string) => runtime.read('startup').canonical.datasheets.find((sheet) => sheet.catalogueId === catalogueId)
  expect({
    shared: runtime.read('version-1.canonical').datasheets[0] === held(`version-1~${book}`),
    older: Object.keys(held(`version-2~${book}`)!).toSorted(),
    own: runtime.read('version-2.canonical').datasheets[0]?.name,
  }).toEqual({ shared: true, older: ['catalogueId', 'faction', 'id', 'lookup', 'referenceRoute'], own: 'Intercessor Squad' })
})

it('reads the startup reference once, though another read asks for it part way through', () => {
  withEditions(true)
  const runtime = readCatalogueRuntime(directory, output)
  const reads = vi.spyOn(fs, 'readFileSync')
  const steps = runtime.startupSteps()
  steps.next()
  runtime.read('version-1.canonical')
  completeSteps(steps)
  const files = reads.mock.calls.map(([file]) => path.basename(String(file)))
  reads.mockRestore()
  expect(files.filter((file) => file === 'startup.json')).toHaveLength(1)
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
    documents: corpus.documents.filter((document) => document.id.startsWith(`datasheet:version-2~${book}:`)).length,
    records: versionRecords(corpus, `version-2~${book}`).datasheets.map((sheet) => [sheet.catalogueId, sheet.name]),
  }).toEqual({
    revision: referenceCorpusFor({ ...sources, canonicalCatalogue: () => versions.canonicalCatalogue(null) })!.revision,
    documents: 1,
    records: [
      [book, 'Intercessor Squad'],
      [`version-2~${book}`, 'Intercessor Squad'],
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
  const read = (number: number) => versions.catalogueFor(`version-${number}~${book}`)
  const first = read(1)!
  const second = read(2)!
  read(1)
  read(3)
  expect({ first: read(1) === first, second: read(2) === second }).toEqual({ first: true, second: false })
})

it('retains a recently read reference version after another version is read', () => {
  const versions = withEditions()
  const read = (number: number) => versions.canonicalFor(`version-${number}~${book}`)
  const first = read(1)
  read(2)
  read(1)
  read(3)
  fs.unlinkSync(path.join(output, 'version-1.canonical.json'))
  expect(read(1)).toBe(first)
})

it('keeps the most recently prepared reference versions up to the cap', () => {
  const versions = withEditions()
  versions.prepare()
  fs.rmSync(output, { recursive: true })
  expect([2, 3].map((number) => versions.canonicalFor(`version-${number}~${book}`)?.datasheets.length)).toEqual([1, 1])
})

it('restores the previous runtime when replacement publication fails', () => {
  writeCatalogueRuntime(directory, output)
  const rename = fs.renameSync
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (to === output && !String(from).includes('.previous-')) throw new Error('Publication failed')
    rename(from, to)
  })
  expect(() => writeCatalogueRuntime(directory, output)).toThrow('Publication failed')
  expect(
    readCatalogueRuntime(directory, output)
      .read('startup')
      .canonical.datasheets.map((sheet) => sheet.catalogueId),
  ).toEqual([book])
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

it('lists factions, references, search and combat pickers from the compiled runtime without loading a rules version', () => {
  withEditions()
  fs.rmSync(path.join(directory, 'editions'), { recursive: true })
  const versions = compiledOnly()
  expect([
    versions.factions()!.factions.length,
    versions.canonicalCatalogue(null)!.datasheets.length,
    versions.combatUnits().length,
    versions.searchIndex()!.datasheets.length,
  ]).toEqual([4, 4, 1, 1])
})

/** A compiled shelf of the book, as `collectionUnitsFor` files the datasheets a collection holds. */
const compiledShelf = (name: string) => [
  { catalogueId: book, name: 'Adeptus Astartes', units: [{ id: intercessorSquad.entryId, slug: 'intercessor-squad', name, points: 85 }] },
]

it('serves the collection from the compiled runtime without loading the catalogue', () => {
  withEditions()
  replaceRuntimeFile('startup', JSON.stringify({ ...compiledStartup(), collectionUnits: compiledShelf('Compiled Intercessor Squad') }))
  expect(unitNames(compiledOnly().collectionUnits())).toEqual(['Compiled Intercessor Squad'])
})

it('fills the collection from the shelves of a runtime compiled before it carried one, without loading the catalogue', () => {
  withEditions()
  // A runtime compiled before it carried the collection held its datasheets in its shelves, as its snapshot's tree filed them.
  const { collectionUnits: _collectionUnits, ...older } = compiledStartup()
  replaceRuntimeFile('startup', JSON.stringify({ ...older, combatUnits: compiledShelf('Intercessor Squad') }))
  expect(unitNames(compiledOnly().collectionUnits())).toEqual(['Intercessor Squad'])
})
