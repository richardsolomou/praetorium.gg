import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readCatalogueRuntime } from '../../src/server/catalogueRuntime'
import { writeCatalogueRuntime } from './catalogueRuntime'
import { prepareCatalogueRuntime, runtimeCacheKey, type RuntimeStore } from './catalogueRuntimeCache'
import { installRuntimeArchive } from './catalogueRuntimeDistribution'

// A release that defines no book, so the snapshot compiles to an empty runtime: these tests read only how one is stored.
vi.mock('../../src/server/vsDataPoints', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/server/vsDataPoints')>()
  const { vsRosterData } = await import('../../src/shared/vsDataLegality')
  const roster = () =>
    vsRosterData(
      { release: 'test', rulesVersion: { edition: '11th', update: 'test' }, unavailable: [], points: [], definitions: {} },
      { books: {}, detachments: {}, units: {}, enhancements: {} },
      null,
      () => undefined,
    )
  return {
    ...original,
    *vsRosterDefinitionsSteps() {
      yield
      return { ...roster(), rulesVersion: 'test' }
    },
  }
})

let directory: string
let cacheRoot: string
let output: string
const compile = vi.fn((source: string, target: string) => writeCatalogueRuntime(source, target))
const offline: RuntimeStore = { has: async () => true, download: vi.fn(async () => false), upload: vi.fn(async () => 'skipped') }
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-runtime-cache-'))
  cacheRoot = path.join(directory, 'cache')
  output = path.join(directory, 'output', 'catalogue-runtime')
  fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify({ summaries: 'authored-test' }))
  vi.clearAllMocks()
})
afterEach(() => fs.rmSync(directory, { recursive: true, force: true }))

const key = () => runtimeCacheKey(directory, 'sources')

it('compiles the runtime once and restores it for the next build', async () => {
  const first = await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, offline)
  fs.rmSync(output, { recursive: true })
  const second = await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, offline)
  expect({ first, second, compiled: compile.mock.calls.length, restored: fs.existsSync(path.join(output, 'startup.json')) }).toEqual({
    first: 'compiled',
    second: 'cached',
    compiled: 1,
    restored: true,
  })
})

it('compiles again after the snapshot changes', async () => {
  await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, offline)
  fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify({ summaries: 'changed' }))
  const result = await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, offline)
  expect({ result, compiled: compile.mock.calls.length }).toEqual({ result: 'compiled', compiled: 2 })
})

it('compiles again after a compiler source changes', async () => {
  await prepareCatalogueRuntime(directory, output, cacheRoot, runtimeCacheKey(directory, 'before'), compile, offline)
  const result = await prepareCatalogueRuntime(directory, output, cacheRoot, runtimeCacheKey(directory, 'after'), compile, offline)
  expect({ result, compiled: compile.mock.calls.length }).toEqual({ result: 'compiled', compiled: 2 })
})

it('discards a cached runtime that fails verification', async () => {
  await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, offline)
  const [entry] = fs.readdirSync(cacheRoot)
  fs.appendFileSync(path.join(cacheRoot, entry!, 'startup.json'), ' ')
  const result = await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, offline)
  expect({ result, compiled: compile.mock.calls.length, entries: fs.readdirSync(cacheRoot) }).toEqual({
    result: 'compiled',
    compiled: 2,
    entries: [entry],
  })
})

it('shares a fresh compile under its key as an archive that installs identically', async () => {
  const uploads: { key: string; archive: Uint8Array }[] = []
  const store: RuntimeStore = {
    has: async () => false,
    download: async () => false,
    upload: async (shared, archive) => void uploads.push({ key: shared, archive }),
  }
  await prepareCatalogueRuntime(directory, output, null, key(), compile, store)
  const installed = path.join(directory, 'installed')
  installRuntimeArchive(directory, installed, uploads[0]!.archive)
  expect({ keys: uploads.map((upload) => upload.key), startup: readCatalogueRuntime(directory, installed).read('startup') }).toEqual({
    keys: [key()],
    startup: readCatalogueRuntime(directory, output).read('startup'),
  })
})

it('restores a shared runtime instead of compiling, and caches it', async () => {
  const store: RuntimeStore = {
    has: async () => true,
    download: async (source, target) => {
      writeCatalogueRuntime(source, target)
      return true
    },
    upload: vi.fn(async () => 'uploaded'),
  }
  const first = await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, store)
  fs.rmSync(output, { recursive: true })
  const second = await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, offline)
  expect({
    first,
    second,
    compiled: compile.mock.calls.length,
    uploaded: (store.upload as ReturnType<typeof vi.fn>).mock.calls.length,
  }).toEqual({
    first: 'downloaded',
    second: 'cached',
    compiled: 0,
    uploaded: 0,
  })
})

it('keeps the compiled runtime when sharing it fails', async () => {
  const store: RuntimeStore = {
    has: async () => false,
    download: async () => false,
    upload: async () => {
      throw new Error('store is read-only')
    },
  }
  const result = await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, store)
  expect({ result, startup: fs.existsSync(path.join(output, 'startup.json')) }).toEqual({ result: 'compiled', startup: true })
})

it('shares a cached runtime the store does not hold yet', async () => {
  await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, offline)
  const uploads: string[] = []
  const store: RuntimeStore = { has: async () => false, download: async () => false, upload: async (shared) => void uploads.push(shared) }
  const result = await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, store)
  expect({ result, uploads, compiled: compile.mock.calls.length }).toEqual({ result: 'cached', uploads: [key()], compiled: 1 })
})

it('leaves a cached runtime alone when the store holds it', async () => {
  await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, offline)
  const upload = vi.fn(async () => 'uploaded')
  const result = await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, {
    has: async () => true,
    download: async () => false,
    upload,
  })
  expect({ result, uploads: upload.mock.calls.length }).toEqual({ result: 'cached', uploads: 0 })
})

it('compiles without storing when the cache is off', async () => {
  const result = await prepareCatalogueRuntime(directory, output, null, key(), compile, offline)
  expect({ result, cache: fs.existsSync(cacheRoot) }).toEqual({ result: 'compiled', cache: false })
})

const age = (location: string, days: number) => {
  const then = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  fs.utimesSync(location, then, then)
}

it('removes cached runtimes nobody has used for three days', async () => {
  const stale = path.join(cacheRoot, 'stale')
  fs.mkdirSync(stale, { recursive: true })
  age(stale, 4)
  await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, offline)
  expect(fs.existsSync(stale)).toBe(false)
})

it('keeps a cached runtime that is still being restored', async () => {
  await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, offline)
  age(path.join(cacheRoot, key()), 4)
  await prepareCatalogueRuntime(directory, output, cacheRoot, key(), compile, offline)
  await prepareCatalogueRuntime(directory, output, cacheRoot, 'other', compile, offline)
  expect(fs.existsSync(path.join(cacheRoot, key()))).toBe(true)
})
