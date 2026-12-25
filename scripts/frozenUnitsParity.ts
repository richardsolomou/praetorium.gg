import fs from 'node:fs'
import path from 'node:path'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { compareFrozen, freezeLists, frozenGate, readFrozenFile } from './lib/frozenUnitsParity'
import { gateArguments } from './lib/gateArguments'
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
 * base file with this projection: in the base checkout, take this branch's `scripts/frozenUnitsParity.ts`,
 * `scripts/lib/frozenUnitsParity.ts` and `scripts/lib/gateArguments.ts` (`git checkout <branch> -- <the three paths>`), run
 * it, then restore them.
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
