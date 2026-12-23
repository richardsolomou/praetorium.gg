import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { loadSnapshotWithRules } from './lib/catalogueSnapshotLoad'
import { newlyUnresolved, savedBattles, type Unresolved, unresolvedBattlefields } from './lib/savedBattlefields'

/**
 * The battlefields gate: every saved battle in a local production copy (`scripts/fetchProductionCopy.ts`) with its layout,
 * deployment and saved objectives found as the battle screen finds them, at the battle's own size and deployment. It names
 * each one that isn't found, without saying how many battles hold it, and writes them to `--out` by a hash of the battle's
 * ID. Run it on a base checkout and on a branch from the same copy, then pass the base's file as `--against` to the
 * branch's run: it names only what the base still found.
 *
 * `--gate` is the form a public CI log can carry: the base run prints nothing, since a log can hold an ID no catalogue
 * knows, and the comparing run exits 1 when it names anything. Delete the copy and both files afterwards.
 *
 *   pnpm exec tsx scripts/savedBattlefields.ts [catalogue directory] [list copy] --out data-dev/saved-battlefields.json [--against file] [--gate]
 */
const { values, positionals } = parseArgs({
  options: {
    out: { type: 'string', default: 'data-dev/saved-battlefields.json' },
    against: { type: 'string' },
    gate: { type: 'boolean', default: false },
  },
  allowPositionals: true,
})
// The run writes `--out` before it reads `--against`, so one file for both would compare the run with itself.
if (values.against && path.resolve(values.against) === path.resolve(values.out)) {
  throw new Error('--out and --against name the same file; give each side its own')
}
const { rules } = loadSnapshotWithRules(path.resolve(positionals[0] ?? 'catalogue-data'))
const unresolved = unresolvedBattlefields(await savedBattles(path.resolve(positionals[1] ?? 'data-dev/production-lists.ndjson.gz')), rules)
fs.mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true })
fs.writeFileSync(values.out, JSON.stringify(unresolved), { mode: 0o600 })

if (values.against) {
  const broken = newlyUnresolved(JSON.parse(fs.readFileSync(values.against, 'utf8')) as Unresolved, unresolved)
  console.log(broken.length ? 'saved battlefields newly unresolved:' : 'every saved battlefield the base resolved still resolves')
  for (const name of broken) console.log(`  ${name}`)
  if (values.gate && broken.length) process.exitCode = 1
} else if (!values.gate) {
  for (const name of [...new Set(Object.values(unresolved).flat())].toSorted()) console.log(name)
}
