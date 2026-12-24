import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { compareFrozen, freezeLists, frozenGate, readFrozenFile } from './lib/frozenUnitsParity'
import { savedLists } from './lib/vsDataRosterParity'

/**
 * The battles gate: what every saved roster, battle list and sealed entry in a local production copy
 * (`scripts/fetchProductionCopy.ts`) freezes into a battle, on its own rules version: each unit's entry, models, wounds,
 * model lines and their wounds, wargear, attachment, transport it starts embarked in and transport capacity as
 * `frozenUnits` gives them, written to `--out` keyed by a hash of the list's kind and ID so the file names no list. Run it
 * on a base checkout and on a branch from the same copy, then pass the base's file as `--against` to the branch's run: it
 * prints how many lists freeze the same units, how many the branch dropped or added, how many change each field, and
 * which VS Data units changed and how.
 * Without `--gate` it only reports and exits 0. Delete the copy and both files afterwards.
 *
 * `--gate` is the form a public CI log can carry: it prints no counts, and the comparing run prints only the names of the
 * fields that changed and each changed unit's VS Data ID with its fields, and exits 1 on any change, any unchecked field
 * or no lists at all (`frozenGate`).
 *
 *   pnpm exec tsx scripts/frozenUnitsParity.ts [catalogue directory] [list copy] --out data-dev/frozen-units.json [--against file] [--gate]
 *
 * Each file names the fields it froze. A base file that predates a field, such as one written before the gate froze
 * `startsEmbarkedIn`, leaves that field `null` and listed in `unchecked`: no list is checked on it. To check it, write the
 * base file with this projection: in the base checkout, take this branch's `scripts/frozenUnitsParity.ts` and
 * `scripts/lib/frozenUnitsParity.ts` (`git checkout <branch> -- <both paths>`), run it, then restore them.
 */
const { values, positionals } = parseArgs({
  options: {
    out: { type: 'string', default: 'data-dev/frozen-units.json' },
    against: { type: 'string' },
    gate: { type: 'boolean', default: false },
  },
  allowPositionals: true,
})
// The run writes `--out` before it reads `--against`, so one file for both would compare the run with itself.
if (values.against && path.resolve(values.against) === path.resolve(values.out)) {
  throw new Error('--out and --against name the same file; give each side its own')
}
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const listFile = path.resolve(positionals[1] ?? 'data-dev/production-lists.ndjson.gz')
const { catalogue, rules } = loadSnapshot(directory)
const editions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
)

const frozen = freezeLists(await savedLists(listFile), editions)
fs.mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true })
fs.writeFileSync(values.out, JSON.stringify(frozen), { mode: 0o600 })

if (values.against) {
  const counts = compareFrozen(readFrozenFile(JSON.parse(fs.readFileSync(values.against, 'utf8'))), frozen)
  if (values.gate) {
    const gate = frozenGate(counts)
    for (const line of gate.lines) console.log(line)
    if (gate.failed) process.exitCode = 1
  } else {
    if (counts.unchecked.length) console.warn(`Not checked, the base file predates them: ${counts.unchecked.join(', ')}`)
    console.log(JSON.stringify(counts))
  }
} else if (!values.gate) console.log(`${Object.keys(frozen.lists).length} lists frozen to ${values.out}`)
