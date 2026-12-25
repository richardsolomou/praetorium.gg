import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { gateArguments } from './lib/gateArguments'
import { compareVerdicts, verdictGate, type Verdicts } from './lib/listVerdictCompare'
import { savedLists } from './lib/vsDataRosterParity'

/**
 * The whole-list gate: each list in a local production copy (`scripts/fetchProductionCopy.ts`) priced, its points and errors
 * written to `--out` under a hash of its kind and ID. Run it on a base checkout and a branch from one copy, passing the base's
 * file as `--against`; `--gate` prints only what a public log can carry and exits 1 on any change (`verdictGate`).
 *
 *   pnpm exec tsx scripts/listVerdicts.ts [catalogue directory] [list copy] --out data-dev/list-verdicts.json [--against file] [--gate]
 */
const { out, against, gate, directory, listFile } = gateArguments('data-dev/list-verdicts.json')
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
fs.writeFileSync(path.resolve(out), JSON.stringify(verdicts), { mode: 0o600 })
if (!gate) {
  const priced = Object.values(verdicts).filter(Boolean).length
  console.log(`${Object.keys(verdicts).length} lists, ${priced} priced, ${Object.keys(verdicts).length - priced} unpriced`)
}

if (against) {
  const before: Verdicts = JSON.parse(fs.readFileSync(path.resolve(against), 'utf8'))
  if (gate) {
    const { lines, failed } = verdictGate(before, verdicts)
    for (const line of lines) console.log(line)
    if (failed) process.exitCode = 1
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
