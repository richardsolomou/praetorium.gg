import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { catalogueSources } from '../../src/server/catalogueSources'
import { readCatalogueComposition } from '../../src/server/catalogueComposition'
import { vsOnlySnapshot } from '../../src/server/vsOnly.fixtures'
import { refreshLiveCatalogue } from './liveCatalogue'
import { prepareLiveRevision } from './liveCatalogueRefresh'

const authoring = 'a'.repeat(64)
const compiler = 'c'.repeat(64)
const configured = readCatalogueComposition(path.resolve('catalogue'))!
// Upstream has moved past the checkout's pins, as it has whenever a release publishes a refreshed catalogue.
const upstream = {
  sources: { ...catalogueSources, definitions: { ...catalogueSources.definitions, revision: 'f'.repeat(40) } },
  composition: configured,
  changed: true,
}

vi.mock('./catalogueUpstream', () => ({ resolveCatalogueUpstream: async () => upstream }))
const materializeCatalogue = vi.hoisted(() =>
  vi.fn(async (_directory: string): Promise<void> => {
    throw new Error('unchanged sources must not be materialized')
  }),
)
vi.mock('./catalogueMaterialize', () => ({ materializeCatalogue }))
/** Writes what `composeCatalogue` records of each rules version's prices, unless a test leaves it out. */
const published = vi.hoisted(() => ({ prices: true }))
const writePrices = (directory: string) =>
  fs.writeFileSync(
    path.join(directory, 'prices.json'),
    JSON.stringify(Object.fromEntries(configured.editions.map(({ edition }) => [edition.id, 'e'.repeat(64)]))),
  )
const fetchPinnedSnapshot = vi.hoisted(() =>
  vi.fn(async (_directory: string): Promise<void> => {
    throw new Error('a published catalogue must not need the pinned snapshot')
  }),
)
vi.mock('../../src/server/catalogueSnapshot', async (actual) => ({
  ...(await actual<typeof import('../../src/server/catalogueSnapshot')>()),
  fetchPinnedSnapshot,
}))
// The catalogue a release's refresh materialized, as `composeCatalogue` records it.
vi.mock('./liveCatalogueArchive', () => ({
  fetchLiveCatalogue: async (_target: string, directory: string) => {
    fs.mkdirSync(directory, { recursive: true })
    fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify({ definitions: 'f'.repeat(40) }))
    fs.writeFileSync(
      path.join(directory, 'composition.json'),
      `${JSON.stringify({ ...upstream.composition, baseSources: upstream.sources }, null, 2)}\n`,
    )
    if (published.prices) writePrices(directory)
    return { authoring, sources: 'published' }
  },
}))
vi.mock('./catalogueOutputs', () => ({
  prepareCatalogueOutputs: async (_directory: string, staging: string) => {
    fs.mkdirSync(path.join(staging, 'runtime'), { recursive: true })
    fs.writeFileSync(path.join(staging, 'runtime/manifest.json'), '{}')
    fs.mkdirSync(path.join(staging, 'public'), { recursive: true })
    const manifest = {
      revision: 'a'.repeat(64),
      reference: { core: '/r.bin', search: '/s.bin', parts: {} },
      construction: { catalogue: '/c.bin', rules: '/d.bin', editions: {} },
    }
    fs.writeFileSync(path.join(staging, 'public/offline-reference-version.json'), JSON.stringify(manifest))
    return path.join(staging, 'public')
  },
}))

const directories: string[] = []
afterEach(() => {
  vi.unstubAllEnvs()
  published.prices = true
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

it('finds unchanged upstream sources unchanged after starting from the published catalogue', async () => {
  vi.stubEnv('R2_ACCOUNT_ID', '0'.repeat(32))
  vi.stubEnv('R2_ACCESS_KEY_ID', 'key')
  vi.stubEnv('R2_SECRET_ACCESS_KEY', 'secret')
  vi.stubEnv('CATALOGUE_DIR', undefined)
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-live-refresh-'))
  directories.push(parent)
  const root = path.join(parent, compiler)
  await refreshLiveCatalogue(root, prepareLiveRevision(root, compiler, { bootstrap: true, archive: { target: 'production', authoring } }))

  expect(await refreshLiveCatalogue(root, prepareLiveRevision(root, compiler))).toBe(false)
})

it('builds an unchanged catalogue again once the build leaves a source out, and checks it against the revocations', async () => {
  vi.stubEnv('R2_ACCOUNT_ID', '0'.repeat(32))
  vi.stubEnv('R2_ACCESS_KEY_ID', 'key')
  vi.stubEnv('R2_SECRET_ACCESS_KEY', 'secret')
  vi.stubEnv('CATALOGUE_DIR', undefined)
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-live-refresh-'))
  directories.push(parent)
  const root = path.join(parent, compiler)
  await refreshLiveCatalogue(root, prepareLiveRevision(root, compiler, { bootstrap: true, archive: { target: 'production', authoring } }))
  vi.stubEnv('CATALOGUE_DISABLED_SOURCES', 'icons')
  // A build that still holds the source left out, so only the revocation check stands between it and the replica.
  materializeCatalogue.mockImplementationOnce(async (directory) => {
    fs.mkdirSync(directory, { recursive: true })
    fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify({ definitions: 'f'.repeat(40), icons: 'e'.repeat(40) }))
  })

  await expect(refreshLiveCatalogue(root, prepareLiveRevision(root, compiler))).rejects.toThrow('catalogue source icons has been revoked')
})

it('starts a preview from the pinned snapshot with only the read-only snapshot key', async () => {
  for (const name of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'CATALOGUE_DIR']) vi.stubEnv(name, undefined)
  vi.stubEnv('SNAPSHOT_R2_ACCOUNT_ID', '0'.repeat(32))
  vi.stubEnv('SNAPSHOT_R2_ACCESS_KEY_ID', 'key')
  vi.stubEnv('SNAPSHOT_R2_SECRET_ACCESS_KEY', 'secret')
  fetchPinnedSnapshot.mockImplementationOnce(async (directory) => {
    fs.mkdirSync(directory, { recursive: true })
    fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify({ definitions: catalogueSources.definitions.revision }))
    fs.writeFileSync(path.join(directory, 'composition.json'), JSON.stringify({ ...configured, baseSources: catalogueSources }))
    writePrices(directory)
  })
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-live-refresh-'))
  directories.push(parent)
  const root = path.join(parent, compiler)

  expect(await refreshLiveCatalogue(root, prepareLiveRevision(root, compiler, { bootstrap: true }))).toBe(true)
})

it('composes a published catalogue again when it records no prices revisions', async () => {
  vi.stubEnv('R2_ACCOUNT_ID', '0'.repeat(32))
  vi.stubEnv('R2_ACCESS_KEY_ID', 'key')
  vi.stubEnv('R2_SECRET_ACCESS_KEY', 'secret')
  vi.stubEnv('CATALOGUE_DIR', undefined)
  published.prices = false
  fetchPinnedSnapshot.mockImplementationOnce(async (directory) => {
    fs.mkdirSync(directory, { recursive: true })
    fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify({ definitions: catalogueSources.definitions.revision }))
    fs.writeFileSync(path.join(directory, 'composition.json'), JSON.stringify({ ...configured, baseSources: catalogueSources }))
  })
  materializeCatalogue.mockImplementationOnce(async (directory) => {
    fs.mkdirSync(directory, { recursive: true })
    fs.writeFileSync(path.join(directory, 'revision.json'), JSON.stringify({ definitions: catalogueSources.definitions.revision }))
    fs.writeFileSync(path.join(directory, 'composition.json'), JSON.stringify({ ...configured, baseSources: catalogueSources }))
    writePrices(directory)
  })
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-live-refresh-'))
  directories.push(parent)
  const root = path.join(parent, compiler)
  await refreshLiveCatalogue(root, prepareLiveRevision(root, compiler, { bootstrap: true, archive: { target: 'production', authoring } }))
  expect(materializeCatalogue).toHaveBeenCalledOnce()
})

it('follows upstream from a catalogue VS Data alone builds, as the snapshot without the BSData tree is', async () => {
  for (const name of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'SNAPSHOT_R2_ACCESS_KEY_ID']) vi.stubEnv(name, undefined)
  const prior = vsOnlySnapshot()
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-live-refresh-'))
  directories.push(prior, parent)
  vi.stubEnv('CATALOGUE_DIR', prior)
  materializeCatalogue.mockImplementationOnce(async (directory) => {
    const next = vsOnlySnapshot()
    fs.cpSync(next, directory, { recursive: true })
    fs.rmSync(next, { recursive: true, force: true })
  })
  const root = path.join(parent, compiler)

  expect(await refreshLiveCatalogue(root, prepareLiveRevision(root, compiler))).toBe(true)
})
