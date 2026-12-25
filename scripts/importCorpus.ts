/**
 * Ranks what the importer could not read of real lists; ones that placed are legal, so a loss is the importer's or the
 * catalogue's fault, or a hand edit. `--live` imports against the upstream catalogue production serves, which takes minutes
 * whenever upstream has moved.
 *
 *   pnpm exec tsx scripts/importCorpus.ts fetch [40kstats | lexmechanic | listforge | all]
 *   pnpm exec tsx scripts/importCorpus.ts run [directory] [--source 40kstats] [--since 2026-06-20] [--out results.json] [--live]
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import type { RosterPick } from '../src/core/roster'
import { CORPUS_ROOT, fetchSource, SOURCES } from './lib/importCorpusSources'
import { IMPORT_FALLBACKS as FALLBACKS } from '../src/shared/importedVsPicks'
import { importCorpusLists, liveCorpusCatalogue } from './lib/importCorpusLists'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { since: { type: 'string' }, out: { type: 'string' }, source: { type: 'string' }, live: { type: 'boolean' } },
})
const [command = 'run', target] = positionals

if (command === 'fetch') {
  const wanted = target ?? 'all'
  for (const source of SOURCES.filter((candidate) => wanted === 'all' || candidate === wanted)) {
    const { added, total, directory } = await fetchSource(source)
    console.log(`${source}: ${added} new, ${total} held, in ${directory}`)
  }
} else if (command === 'run') {
  const since = values.since
  const out = values.out
  const source = values.source ?? '40kstats'
  const pinned = path.resolve(process.env.CATALOGUE_DIR ?? 'catalogue-data')
  const catalogueDirectory = values.live ? await liveCorpusCatalogue(pinned) : pinned
  run(target ?? path.join(CORPUS_ROOT, source), since, out, catalogueDirectory)
} else throw new Error(`Unknown command ${command}: use fetch or run`)

function run(directory: string, since: string | undefined, out: string | undefined, catalogueDirectory: string) {
  const results = importCorpusLists([directory], { since }, catalogueDirectory).lists.map(
    ({ listing, dataVersion, imported, fallbacks }) => ({
      ...listing,
      dataVersion,
      format: imported.format,
      catalogue: imported.catalogueName,
      units: imported.units.length,
      vsPicks: imported.units.filter((unit: RosterPick) => unit.vs).length,
      fallbacks,
      unknown: imported.unknown,
      unplaced: imported.unplaced,
      reportedPoints: imported.reportedPoints,
      currentPoints: imported.currentPoints,
    }),
  )
  if (out) fs.writeFileSync(out, JSON.stringify(results, null, 1))

  const issues = new Map<string, Set<string>>()
  const note = (key: string, id: string) => issues.set(key, (issues.get(key) ?? new Set()).add(id))
  for (const result of results) {
    if (!result.units) {
      note(`unread | ${result.unknown[0]?.reason ?? 'no units'}`, result.list)
      continue
    }
    for (const unknown of result.unknown) note(`${result.faction ?? result.catalogue} | ${unknown.name} | ${unknown.reason}`, result.list)
    for (const unit of result.unplaced)
      for (const choice of unit.choices)
        note(
          `${result.faction ?? result.catalogue} | ${unit.unit.replace(/\s*\(entry \d+\)$/, '')} | ${choice.name} | ${choice.reason}`,
          result.list,
        )
  }
  const isClean = (result: (typeof results)[number]) => result.units > 0 && !result.unknown.length && !result.unplaced.length
  const clean = results.filter(isClean).length
  const vsPicks = results.reduce((total, result) => total + result.vsPicks, 0)
  const units = results.reduce((total, result) => total + result.units, 0)
  console.log(
    `${results.length} lists, ${clean} clean, ${results.filter((result) => !result.units).length} unread; ${vsPicks} of ${units} units by VS Data IDs`,
  )
  const newest = Math.max(0, ...results.map((result) => result.dataVersion ?? 0))
  const current = results.filter((result) => result.dataVersion === newest)
  if (newest) console.log(`${current.length} on the official app's newest data (v${newest}), ${current.filter(isClean).length} clean`)
  // In a fixed order so two runs compare line by line; every such unit is heard with a reason, so `unreached` stays 0 unless
  // that breaks.
  const why = new Map<string, number>(FALLBACKS.map((fallback) => [fallback, 0]))
  for (const result of results) for (const { fallback } of result.fallbacks) why.set(fallback, why.get(fallback)! + 1)
  const reported = [...why.values()].reduce((total, n) => total + n, 0)
  console.log(
    `${units - vsPicks} units kept as catalogue picks: ${[...why].map(([fallback, n]) => `${fallback} ${n}`).join(', ')}, unreached ${units - vsPicks - reported}`,
  )
  for (const [key, lists] of [...issues].toSorted((left, right) => right[1].size - left[1].size)) console.log(`${lists.size}\t${key}`)
}
