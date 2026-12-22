import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { catalogueSources } from '../../src/server/catalogueSources'
import { catalogueCompositionSchema } from '../../src/server/catalogueComposition'
import { materializeCatalogue } from './catalogueMaterialize'

let root: string
let directory: string
const disabled = new Set(['icons', 'battlemaster', 'translations', 'summaries'] as const)
const bsdata = { repository: 'BSData/branch', branch: 'main', revision: 'a'.repeat(40), license: null }
const edition = (id: string, base = false) => ({
  edition: { id, name: id, status: 'released', default: base, catalogueIds: ['cat'], releases: [{ at: 1, status: 'released' }] },
  ...(base ? { base: true } : {}),
  sources: {},
  overlays: [],
})
const composition = (manifest: object) =>
  catalogueCompositionSchema.parse({
    format: 'praetorium.catalogue-composition.v1',
    overlays: [],
    editions: [edition('current', true)],
    ...manifest,
  })

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-composition-'))
  directory = path.join(root, 'data')
  fs.mkdirSync(directory)
  fs.writeFileSync(path.join(directory, 'previous.json'), '{}')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) => {
      throw new Error(`unexpected request ${String(url)}`)
    }),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  fs.rmSync(root, { recursive: true, force: true })
})

const materialize = (manifest: object) =>
  materializeCatalogue(directory, catalogueSources, {
    disabled,
    composition: composition(manifest),
    patchesDirectory: path.join(root, 'patches'),
  })

// Base editions can't overlay or replace sources at all (the schema refuses it), so these cases use a second version.
// Overlays and per-version source replacements only ever replaced BSData files, which no snapshot holds any more, so
// building without them would quietly drop the correction they carried.
it.each([
  ['a root overlay', { overlays: [{ source: 'definitions', ...bsdata, files: ['Custodes.json'] }] }],
  [
    'a rules version overlay',
    {
      editions: [
        edition('current', true),
        { ...edition('codex'), overlays: [{ source: 'definitions', ...bsdata, files: ['Custodes.json'] }] },
      ],
    },
  ],
  ['a rules version source', { editions: [edition('current', true), { ...edition('codex'), sources: { definitions: bsdata } }] }],
])('refuses a composition that names the BSData tree in %s, keeping the previous catalogue', async (_case, manifest) => {
  await expect(materialize(manifest)).rejects.toThrow('composition names the retired BSData source')
  expect(fs.readdirSync(directory)).toEqual(['previous.json'])
  expect(fetch).not.toHaveBeenCalled()
})

// Only the base rules version composes from the pinned sources; another one copied from them would be the base again.
it('refuses a rules version other than the base that pins no published snapshot', async () => {
  await expect(materialize({ editions: [edition('current', true), edition('codex')] })).rejects.toThrow(
    'rules version codex pins no published snapshot',
  )
  expect(fs.readdirSync(directory)).toEqual(['previous.json'])
})
