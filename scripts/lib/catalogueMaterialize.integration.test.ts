import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { zipSync } from 'fflate'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readCatalogueComposition } from '../../src/server/catalogueComposition'
import { catalogueSources } from '../../src/server/catalogueSources'
import { packCatalogueSnapshot } from '../../src/server/catalogueSnapshot'
import { materializeCatalogue } from './catalogueMaterialize'
import { ustar } from '../../src/server/ustar.fixtures'
import { vsDataReleaseFiles } from '../../src/server/vsData.fixtures'

let root: string
let directory: string
const summaries = ustar(vsDataReleaseFiles([{ kind: 'ability', id: 'test.rule', aliases: [], summary: 'A summary.' }], 'MFM 1.7'))

function sources() {
  return {
    ...catalogueSources,
    icons: { ...catalogueSources.icons, icons: { 'test-faction': 'test/icon.svg' } },
    summaries: {
      repository: 'example/summaries',
      release: 'v1.0.0',
      asset: 'summaries-v1.0.0.tar',
      license: 'MIT',
      revision: summaries.revision,
      earlier: [],
    },
  }
}

function archive(files: Record<string, string>) {
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, value]) => [`repository/${name}`, new TextEncoder().encode(value)])))
}

function downloads() {
  return vi.fn(async (url: string | URL) => {
    const target = String(url)
    if (target.includes(`/${catalogueSources.icons.repository}/zip/`)) {
      return new Response(
        archive({
          'src/svgs/test/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
          'src/svgs/unused.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
        }),
      )
    }
    if (target.includes(`/${catalogueSources.translations!.repository}/zip/`))
      return new Response(archive({ 'data/es.json': '{"Necrons":"Necrones"}\n' }))
    if (target.includes('/releases/download/')) return new Response(summaries.archive)
    return new Response(null, { status: 404 })
  })
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-materialize-'))
  directory = path.join(root, 'catalogue-data')
  vi.stubGlobal('fetch', downloads())
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  fs.rmSync(root, { recursive: true, force: true })
})

it('builds from the committed pins', async () => {
  const config = sources()
  await materializeCatalogue(directory, config, { patchesDirectory: path.join(root, 'patches') })

  expect(fs.existsSync(path.join(directory, 'definitions'))).toBe(false)
  // Summaries are compacted here, so their revision is their own rather than the pin's.
  const { summaries: summariesRevision, ...revisions } = JSON.parse(fs.readFileSync(path.join(directory, 'revision.json'), 'utf8'))
  expect([revisions, summariesRevision === config.summaries?.revision]).toEqual([
    Object.fromEntries(Object.entries(config).flatMap(([name, source]) => (name === 'summaries' ? [] : [[name, source.revision]]))),
    false,
  ])
  expect(
    vi
      .mocked(fetch)
      .mock.calls.map(([url]) => (typeof url === 'string' ? url : url instanceof URL ? url.href : url.url))
      .filter((url) => url.includes('codeload.github.com')),
  ).toEqual(
    ['icons', 'translations'].map((name) => {
      const source = config[name as keyof typeof config]!
      return `https://codeload.github.com/${'repository' in source ? source.repository : ''}/zip/${source.revision}`
    }),
  )
})

it('includes only the selected icons', async () => {
  await materializeCatalogue(directory, sources(), { patchesDirectory: path.join(root, 'patches') })

  expect(fs.readdirSync(path.join(directory, 'icons'))).toEqual(['test-faction.svg'])
})

it('omits disabled sources without fetching or retaining old files', async () => {
  fs.mkdirSync(directory)
  fs.writeFileSync(path.join(directory, 'old.json'), '{}')
  const download = vi.fn()
  vi.stubGlobal('fetch', download)
  await materializeCatalogue(directory, sources(), {
    disabled: new Set(['icons', 'translations', 'summaries']),
    patchesDirectory: path.join(root, 'patches'),
  })

  expect({ files: fs.readdirSync(directory), requests: download.mock.calls }).toEqual({ files: ['revision.json'], requests: [] })
})

it('applies local corrections before activating the completed catalogue', async () => {
  const patchesDirectory = path.join(root, 'patches')
  fs.mkdirSync(path.join(patchesDirectory, 'translations'), { recursive: true })
  fs.writeFileSync(
    path.join(patchesDirectory, 'translations', '001-name.patch'),
    'diff --git a/translations/data/es.json b/translations/data/es.json\n--- a/translations/data/es.json\n+++ b/translations/data/es.json\n@@ -1 +1 @@\n-{"Necrons":"Necrones"}\n+{"Necrons":"Necrones corregidos"}\n',
  )
  await materializeCatalogue(directory, sources(), { patchesDirectory })

  expect(JSON.parse(fs.readFileSync(path.join(directory, 'translations', 'data', 'es.json'), 'utf8'))).toEqual({
    Necrons: 'Necrones corregidos',
  })
})

it('preserves the previous catalogue when a correction no longer applies', async () => {
  fs.mkdirSync(directory)
  fs.writeFileSync(path.join(directory, 'previous.json'), '{"id":"previous"}')
  const patchesDirectory = path.join(root, 'patches')
  fs.mkdirSync(path.join(patchesDirectory, 'translations'), { recursive: true })
  fs.writeFileSync(
    path.join(patchesDirectory, 'translations', '001-stale.patch'),
    'diff --git a/translations/data/es.json b/translations/data/es.json\n--- a/translations/data/es.json\n+++ b/translations/data/es.json\n@@ -1 +1 @@\n-{"Necrons":"Old"}\n+{"Necrons":"Corrected"}\n',
  )

  await expect(materializeCatalogue(directory, sources(), { patchesDirectory })).rejects.toThrow('does not apply')
  expect(fs.readdirSync(directory)).toEqual(['previous.json'])
})

it('refuses to replace an activated shared snapshot symlink', async () => {
  const cache = path.join(root, 'cache')
  fs.mkdirSync(cache)
  fs.symlinkSync(cache, directory)

  await expect(materializeCatalogue(directory, sources())).rejects.toThrow('snapshot symlink')
  expect(fs.lstatSync(directory).isSymbolicLink()).toBe(true)
})

it('materializes one source separately without claiming a complete catalogue', async () => {
  await materializeCatalogue(directory, sources(), { source: 'icons', patchesDirectory: path.join(root, 'patches') })

  expect(fs.readdirSync(directory).toSorted()).toEqual(['icons', 'revision.json'])
  expect(() => packCatalogueSnapshot(directory, path.join(root, 'snapshot.zip'), path.join(root, 'current.json'))).toThrow(
    'no translations revision',
  )
})

// Every rules version reads VS Data, so one composed without a pinned release would offer no datasheet at all. A version
// other than the base loads only its own release, so naming the base's release as its summaries pins it none.
it('refuses to compose a rules version no pinned VS Data release describes', async () => {
  const configured = readCatalogueComposition(path.resolve('catalogue'))!
  const { base: _base, ...base } = configured.editions.find((entry) => entry.base)!
  const preview = {
    ...base,
    summaries: base.edition.id,
    edition: { ...base.edition, id: 'mfm-preview', slug: 'mfm-preview', default: false },
  }
  await expect(
    materializeCatalogue(directory, sources(), {
      source: 'summaries',
      composition: { ...configured, editions: [...configured.editions, preview] },
      patchesDirectory: path.join(root, 'patches'),
    }),
  ).rejects.toThrow('rules version mfm-preview has no pinned VS Data release')
})

// Saved picks holding an earlier release's VS IDs still build from its construction file (`constructionIn`), while nothing
// lists or offers a rules version no build composes.
it('keeps an earlier release of a rules version no longer offered as its line’s construction file alone', async () => {
  const retired = ustar(vsDataReleaseFiles([{ kind: 'ability', id: 'test.older', aliases: [], summary: 'Older.' }], 'MFM 1.5'))
  const asset = 'summaries-rules-mfm-1-5.tar'
  const served = downloads()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) => (String(url).endsWith(`/${asset}`) ? new Response(retired.archive) : served(url))),
  )
  const config = sources()
  const pinned = {
    ...config,
    summaries: { ...config.summaries, earlier: [{ release: 'rules-mfm-1-5-v0.1.30', asset, revision: retired.revision }] },
  }

  await materializeCatalogue(directory, pinned, { source: 'summaries', patchesDirectory: path.join(root, 'patches') })

  const files = fs.readdirSync(path.join(directory, 'summaries'))
  expect(files).toContain('mfm-1-5.construction.json')
  expect(files).not.toContain('mfm-1-5.json')
  expect(files).toContain('mfm-1-7.json')
})

it('preserves a snapshot symlink activated while sources are downloading', async () => {
  const cache = path.join(root, 'cache')
  fs.mkdirSync(cache)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      fs.symlinkSync(cache, directory)
      return new Response(archive({ 'data/es.json': '{"Necrons":"Necrones"}\n' }))
    }),
  )

  await expect(
    materializeCatalogue(directory, sources(), { source: 'translations', patchesDirectory: path.join(root, 'patches') }),
  ).rejects.toThrow('snapshot symlink')
  expect(fs.readlinkSync(directory)).toBe(cache)
})

it('rejects an explicitly requested source that is disabled', async () => {
  const download = vi.fn()
  vi.stubGlobal('fetch', download)

  await expect(materializeCatalogue(directory, sources(), { source: 'translations', disabled: new Set(['translations']) })).rejects.toThrow(
    'is disabled',
  )
  expect(download).not.toHaveBeenCalled()
})

it('rejects selected icons containing scripts', async () => {
  const download = downloads()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) =>
      String(url).includes(catalogueSources.icons.repository)
        ? new Response(archive({ 'src/svgs/test/icon.svg': '<svg><script>alert(1)</script></svg>' }))
        : download(url),
    ),
  )

  await expect(materializeCatalogue(directory, sources(), { patchesDirectory: path.join(root, 'patches') })).rejects.toThrow(
    'invalid icon file',
  )
  expect(fs.existsSync(directory)).toBe(false)
})
