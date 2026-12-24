import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import rawComposition from '../../catalogue/composition.json' with { type: 'json' }
import rawSources from '../../catalogue/sources.json' with { type: 'json' }
import { catalogueEditionLoaders } from './catalogueEditions'

const root = path.resolve(import.meta.dirname, '../..')

/** The maps `pricesRevisionOf` hashes for each rules version, as that version reads them. */
const IN_PRICES_REVISION = [
  'catalogue/defined-entries.json',
  ...['books', 'detachments', 'enhancements', 'options', 'units'].map((name) => `catalogue/legacy-ids/${name}.json`),
]
/** Maps no total, verdict or loadout reads: which releases to fetch, and links to rules, missions and Stratagems. */
const UNPRICED = [
  'catalogue/sources.json',
  ...['missions', 'rule-pages', 'rules', 'stratagems'].map((name) => `catalogue/legacy-ids/${name}.json`),
]

/** Every JSON file the modules that load a catalogue and price a list on it import, however far down. */
function pricedMaps() {
  const seen = new Set<string>()
  const open = ['server/catalogueIndex.ts', 'server/rules.ts', 'server/rosterStatus.ts', 'shared/pricing.ts'].map((file) =>
    path.join(root, 'src', file),
  )
  for (const file of open) {
    if (seen.has(file)) continue
    seen.add(file)
    if (file.endsWith('.json')) continue
    for (const [, from] of fs.readFileSync(file, 'utf8').matchAll(/^(?:import|export|\}) (?!type )[^'\n]*from '(\.[^']+)'/gm)) {
      const target = path.resolve(path.dirname(file), from!)
      const module = [target, `${target}.ts`, `${target}.tsx`].find((candidate) => fs.existsSync(candidate))
      if (module) open.push(module)
    }
  }
  return [...seen].filter((file) => file.endsWith('.json')).map((file) => path.relative(root, file))
}

const roster = {
  id: 'list',
  updatedAt: 1,
  catalogueId: 'book',
  detachmentIds: [],
  disposition: null,
  limit: 2_000,
  picks: [],
  waivedRules: [],
  optionalRules: [],
  borrowedDetachmentId: null,
}
const fingerprint = async () => (await import('./pricingFingerprint')).currentFingerprint(roster, 'revision')

beforeEach(() => vi.resetModules())
afterEach(() => vi.doUnmock('../shared/pricing'))

const elsewhere = new Set([...IN_PRICES_REVISION, ...UNPRICED])
const maps = pricedMaps().filter((file) => !elsewhere.has(file))

it('finds the maps pricing reads', () => {
  expect(maps).toContain('src/shared/vsNativeUnits.json')
})

it.each(maps)('misses a current list’s stored summary once %s changes', async (file) => {
  // Nothing but the hash reads the changed map.
  vi.doMock('../shared/pricing', () => ({ savedRosterPriceInput: (input: unknown) => input }))
  const before = await fingerprint()
  vi.resetModules()
  const target = path.join(root, file)
  vi.doMock(target, () => ({ default: { corrected: true } }))
  const after = await fingerprint()
  vi.doUnmock(target)
  expect(after).not.toBe(before)
})

it('moves every price once the release pinned for a retired rules version does', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-pins-'))
  const every = (revision: string) => {
    const [pin] = rawSources.summaries.earlier
    const baseSources = { ...rawSources, summaries: { ...rawSources.summaries, earlier: [{ ...pin, revision }] } }
    fs.writeFileSync(path.join(directory, 'composition.json'), JSON.stringify({ ...rawComposition, baseSources }))
    return catalogueEditionLoaders(
      directory,
      () => null,
      () => null,
    ).everyPricesRevision()
  }
  fs.writeFileSync(path.join(directory, 'prices.json'), JSON.stringify({ [rawComposition.editions[0]!.edition.id]: 'a'.repeat(64) }))
  const [before, after] = [every('a'.repeat(64)), every('b'.repeat(64))]
  fs.rmSync(directory, { recursive: true, force: true })
  expect(before).toEqual(expect.any(String))
  expect(after).not.toBe(before)
})
