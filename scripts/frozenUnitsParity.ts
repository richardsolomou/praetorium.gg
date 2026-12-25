import fs from 'node:fs'
import path from 'node:path'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { compareFrozen, freezeLists, frozenGate, readFrozenFile } from './lib/frozenUnitsParity'
import { gateArguments } from './lib/gateArguments'
import { savedLists } from './lib/vsDataRosterParity'

/**
 * The battles gate: what each list in a local production copy (`scripts/fetchProductionCopy.ts`) freezes into a battle, written
 * to `--out` under a hash of its kind and ID. Run it on a base checkout and a branch from one copy, passing the base's file as
 * `--against`; `--gate` prints only what a public log can carry and exits 1 on any change. Delete the copy and both files
 * afterwards.
 *
 *   pnpm exec tsx scripts/frozenUnitsParity.ts [catalogue directory] [list copy] --out data-dev/frozen-units.json [--against file] [--gate]
 *
 * A field a base file predates is `unchecked`; to check it, write the base file with this branch's copy of this script,
 * `scripts/lib/frozenUnitsParity.ts` and `scripts/lib/gateArguments.ts`.
 */
const { out, against, gate, directory, listFile } = gateArguments('data-dev/frozen-units.json')
const { catalogue, rules } = loadSnapshot(directory)
const editions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
)

const frozen = freezeLists(await savedLists(listFile), editions)
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true })
fs.writeFileSync(out, JSON.stringify(frozen), { mode: 0o600 })

if (against) {
  const counts = compareFrozen(readFrozenFile(JSON.parse(fs.readFileSync(against, 'utf8'))), frozen)
  if (gate) {
    const { lines, failed } = frozenGate(counts)
    for (const line of lines) console.log(line)
    if (failed) process.exitCode = 1
  } else {
    if (counts.unchecked.length) console.warn(`Not checked, the base file predates them: ${counts.unchecked.join(', ')}`)
    console.log(JSON.stringify(counts))
  }
} else if (!gate) console.log(`${Object.keys(frozen.lists).length} lists frozen to ${out}`)
