import fs from 'node:fs'
import path from 'node:path'
import { loadSnapshotWithRules } from './lib/catalogueSnapshotLoad'
import { gateArguments } from './lib/gateArguments'
import { newlyUnresolved, savedBattles, type Unresolved, unresolvedBattlefields } from './lib/savedBattlefields'

/**
 * The battlefields gate: which saved layouts, deployments and objectives of a local production copy
 * (`scripts/fetchProductionCopy.ts`) the battle screen wouldn't find, written to `--out` under a hash of each battle's ID. Run
 * it on a base checkout and a branch from one copy, passing the base's file as `--against`; under `--gate` the base run prints
 * nothing, since a log can hold an ID no catalogue knows. Delete the copy and both files afterwards.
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
