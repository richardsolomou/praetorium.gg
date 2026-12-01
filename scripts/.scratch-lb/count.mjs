// #2333's code-path count (scripts/progress.ts's rule) at a git ref, read through git.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
const ref = process.argv[2]
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 })
const files = new Set(git('ls-tree', '-r', '--name-only', ref).split('\n').filter(Boolean))
const PIPELINE = ['src/server/sync.ts','src/server/catalogueSources.ts','scripts/lib/catalogueMaterialize.ts','scripts/lib/cataloguePatches.ts','scripts/lib/catalogueUpstream.ts']
const CANONICAL = ['src/server/canonicalCatalogue.ts','src/server/canonicalCatalogueSources.ts','src/core/sourceText.ts']
const ROOTS = {
  bsdata: ['src/core/catalogue.ts','src/core/evaluate.ts','src/core/expand.ts','src/shared/catalogueIndex.ts','src/shared/catalogue.ts','src/server/bsdataRecords.ts','src/server/definitionTexts.ts','src/core/retiredCatalogueIds.ts','src/core/editionMigrations.ts','src/core/retainedRosterRules.ts',...CANONICAL,...PIPELINE],
  gdc: ['src/shared/datacards.ts','src/shared/datasheetJoin.ts','src/server/datacards.ts','src/server/datacardFactions.ts',...CANONICAL,...PIPELINE],
  mfm: ['src/shared/mfm.ts','src/server/mfm.ts','src/shared/unitPoints.ts',...PIPELINE],
}
const code = [...files].filter((f) => /^(src|scripts|spacetimedb\/src|mobile\/src|e2e)\//.test(f) && /\.(ts|tsx|mts)$/.test(f) && !/\.(test|fixtures)\.|\.d\.ts$/.test(f))
const resolve = (importer, spec) => {
  if (!spec.startsWith('.')) return null
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(importer), spec))
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((c) => files.has(c)) ?? null
}
const reads = new Map()
for (const file of code) {
  const text = git('show', `${ref}:${file}`)
  const imported = new Set([...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].flatMap((m) => resolve(file, m[1]) ?? []))
  const found = Object.keys(ROOTS).filter((s) => ROOTS[s].some((root) => root === file || imported.has(root)))
  if (found.length) reads.set(file, found)
}
const by = (s) => [...reads.values()].filter((v) => v.includes(s)).length
console.log(JSON.stringify({ ref, total: reads.size, bsdata: by('bsdata'), gdc: by('gdc'), mfm: by('mfm'), importMismatch: reads.get('src/shared/importMismatch.ts') ?? null, cardName: reads.get('src/shared/cardName.ts') ?? null }))
