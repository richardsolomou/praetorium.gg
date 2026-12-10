/**
 * Checks the manifest of a snapshot packed without the BSData, Game Datacards and MFM sources
 * (`catalogue-vs-only.yml`): none of their files, revisions or source entries, and every retained input present.
 *
 *   pnpm exec tsx scripts/checkVsOnlySnapshot.ts <snapshot.zip> <release.json>
 */
import fs from 'node:fs'
import path from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { readSnapshotPointer } from '../src/server/catalogueSnapshot'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import type { SnapshotSourceName } from '../src/server/catalogueSources'
import { CATALOGUE_COMPOSITION_FILE, PRICES_FILE } from '../src/server/pricesRevisions'

const REMOVED = ['definitions', 'points', 'datacards'] as const satisfies readonly SnapshotSourceName[]
const RETAINED = ['battlemaster', 'icons', 'translations', 'summaries'] as const satisfies readonly SnapshotSourceName[]

const [archive, pointerFile] = process.argv.slice(2)
if (!archive || !pointerFile) throw new Error('expected <snapshot.zip> <release.json>')
const pointer = readSnapshotPointer(pointerFile)
const raw = unzipSync(fs.readFileSync(archive), { filter: (file) => file.name === 'manifest.json' })['manifest.json']
if (!raw) throw new Error('the snapshot has no manifest')
const manifest = JSON.parse(strFromU8(raw)) as {
  format: string
  sources?: string[]
  revisions: Record<string, string>
  files: Record<string, string>
}
const files = Object.keys(manifest.files)
const sources = new Set(manifest.sources)
const base = readCatalogueComposition(path.resolve('catalogue'))?.editions.find((entry) => entry.base)?.edition.id
if (!base) throw new Error('catalogue/composition.json names no base rules version')
const problems = [
  ...(manifest.format === 'praetorium.catalogue.v4' ? [] : [`format is ${manifest.format}`]),
  ...REMOVED.flatMap((name) => [
    ...(sources.has(name) ? [`lists ${name} as a source`] : []),
    ...(manifest.revisions[name] ? [`pins a ${name} revision`] : []),
    ...(files.some((file) => file.startsWith(`${name}/`)) ? [`holds ${name} files`] : []),
  ]),
  // Both are built from the removed sources, so a VS-only package holds neither.
  ...(files.some((file) => file.startsWith('canonical/')) ? ['holds a canonical catalogue'] : []),
  ...(files.some((file) => file.startsWith('editions/')) ? ['holds another rules version than the base'] : []),
  ...RETAINED.flatMap((name) => [
    ...(sources.has(name) ? [] : [`does not list ${name} as a source`]),
    ...(manifest.revisions[name] ? [] : [`pins no ${name} revision`]),
    ...(files.some((file) => file.startsWith(`${name}/`)) ? [] : [`holds no ${name} files`]),
  ]),
  ...[`summaries/${base}.json`, `summaries/${base}.construction.json`, CATALOGUE_COMPOSITION_FILE, PRICES_FILE, 'revision.json']
    .filter((file) => !manifest.files[file])
    .map((file) => `holds no ${file}`),
]
if (problems.length) throw new Error(`VS-only snapshot ${pointer.id}: ${problems.join('; ')}`)
const counts = new Map<string, number>()
for (const file of files) counts.set(file.split('/')[0]!, (counts.get(file.split('/')[0]!) ?? 0) + 1)
console.log(`VS-only snapshot ${pointer.id}: sources ${[...sources].join(', ')}`)
for (const [top, count] of [...counts].toSorted(([left], [right]) => left.localeCompare(right))) console.log(`  ${top}: ${count} files`)
