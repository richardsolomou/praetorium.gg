import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { compareVerdicts, verdictGate, type Verdicts } from './lib/listVerdictCompare'
import { savedLists } from './lib/vsDataRosterParity'

/**
 * The whole-list gate: every saved roster, battle list and sealed entry in a local production copy
 * (`scripts/fetchProductionCopy.ts`) priced as Praetorium prices it, its points and errors written to `--out`, keyed by a
 * hash of the list's kind and ID so the file names no list. Run it on a base checkout and on a branch, then pass the
 * base's file as `--against` to the branch's run: it prints how many lists keep their verdict, flip either way, change
 * points or change errors, and each error that comes or goes with how many lists it does so in. Without `--gate` it only
 * reports and exits 0.
 *
 * `--gate` is the form a public CI log can carry: it prints no counts, and the comparing run prints only the names of the
 * changes it found and exits 1 on any change at all (`verdictGate`).
 *
 *   pnpm exec tsx scripts/listVerdicts.ts [catalogue directory] [list copy] --out data-dev/list-verdicts.json [--against file] [--gate]
 */
const { values, positionals } = parseArgs({
  options: {
    out: { type: 'string', default: 'data-dev/list-verdicts.json' },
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

const verdicts: Verdicts = {}
for (const saved of await savedLists(listFile)) {
  const key = createHash('sha256').update(`${saved.kind}:${saved.id}`).digest('hex').slice(0, 16)
  const loaded = editions.catalogueFor(saved.catalogueId)
  let price = null
  try {
    price = loaded && calculateRosterPrice(savedRosterPriceInput(saved), loaded, editions.rulesFor(saved.catalogueId))
  } catch {
    price = null
  }
  verdicts[key] = price
    ? {
        kind: saved.kind,
        edition: loaded?.edition?.id ?? 'base',
        points: price.points,
        errors: price.errors.map((error) => `${error.entryName}: ${error.message}`).toSorted((a, b) => a.localeCompare(b)),
      }
    : null
}
fs.writeFileSync(path.resolve(values.out), JSON.stringify(verdicts), { mode: 0o600 })
if (!values.gate) {
  const priced = Object.values(verdicts).filter(Boolean).length
  console.log(`${Object.keys(verdicts).length} lists, ${priced} priced, ${Object.keys(verdicts).length - priced} unpriced`)
}

if (values.against) {
  const before: Verdicts = JSON.parse(fs.readFileSync(path.resolve(values.against), 'utf8'))
  if (values.gate) {
    const gate = verdictGate(before, verdicts)
    for (const line of gate.lines) console.log(line)
    if (gate.failed) process.exitCode = 1
  } else {
    const { labels, gone, arrived } = compareVerdicts(before, verdicts)
    for (const [label, n] of [...labels].toSorted((a, b) => a[0].localeCompare(b[0]))) console.log(`  ${n} ${label}`)
    const listed = (title: string, errors: Map<string, number>) => {
      if (!errors.size) return
      console.log(`${title}, by lists:`)
      for (const [error, n] of [...errors].toSorted((a, b) => b[1] - a[1])) console.log(`  ${n} ${error}`)
    }
    listed('errors gone', gone)
    listed('errors new', arrived)
  }
}
