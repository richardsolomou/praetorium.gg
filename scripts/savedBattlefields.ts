import fs from 'node:fs'
import path from 'node:path'
import { loadSnapshotWithRules } from './lib/catalogueSnapshotLoad'
import { gateArguments } from './lib/gateArguments'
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
const { out, against, gate, directory, listFile } = gateArguments('data-dev/saved-battlefields.json')
const { rules } = loadSnapshotWithRules(directory)
const unresolved = unresolvedBattlefields(await savedBattles(listFile), rules)
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true })
fs.writeFileSync(out, JSON.stringify(unresolved), { mode: 0o600 })

if (against) {
  const broken = newlyUnresolved(JSON.parse(fs.readFileSync(against, 'utf8')) as Unresolved, unresolved)
  console.log(broken.length ? 'saved battlefields newly unresolved:' : 'every saved battlefield the base resolved still resolves')
  for (const name of broken) console.log(`  ${name}`)
  if (gate && broken.length) process.exitCode = 1
} else if (!gate) {
  for (const name of [...new Set(Object.values(unresolved).flat())].toSorted()) console.log(name)
}
