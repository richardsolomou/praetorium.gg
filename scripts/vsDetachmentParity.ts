import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { offeredDetachments } from '../src/shared/vsDataOffers'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

/**
 * Report-only, for P07b: the Detachments every book offers its lists, in the order players see them, each by the option
 * ID lists store, its name and its force disposition, so two checkouts can be compared. Run it on the base checkout with
 * `--out`, then on the branch with that file as `--against`, from the same catalogue directory. A base checkout without
 * this script takes a copy of it in its `scripts/` directory: it reads only `offeredDetachments`, which both sides have.
 * Prints JSON and writes only `--out`.
 *
 *   pnpm exec tsx scripts/vsDetachmentParity.ts [catalogue directory] [--out <file>] [--against <file>]
 */
const { values, positionals } = parseArgs({ options: { out: { type: 'string' }, against: { type: 'string' } }, allowPositionals: true })
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const { catalogue: loaded } = loadSnapshot(directory)

type Offered = Record<string, { id: string; name: string; disposition: string | null }[]>
const offered: Offered = {}
for (const [book, { name }] of loaded.index.catalogues) {
  const detachments = offeredDetachments(loaded, book)
  if (detachments.length || loaded.detachments.has(book))
    offered[name] = detachments.map(({ id, name: detachment, disposition }) => ({ id, name: detachment, disposition }))
}
if (values.out) fs.writeFileSync(path.resolve(values.out), JSON.stringify({ offered }), { mode: 0o600 })

const report: Record<string, unknown> = {
  books: Object.keys(offered).length,
  detachments: Object.values(offered).reduce((sum, list) => sum + list.length, 0),
}
if (values.against) {
  const before = (JSON.parse(fs.readFileSync(path.resolve(values.against), 'utf8')) as { offered: Offered }).offered
  const changes = {
    added: [] as string[],
    removed: [] as string[],
    renamed: [] as string[],
    disposition: [] as string[],
    reordered: [] as string[],
  }
  for (const book of new Set([...Object.keys(offered), ...Object.keys(before)])) {
    const now = offered[book] ?? []
    const then = before[book] ?? []
    const was = new Map(then.map((detachment) => [detachment.id, detachment]))
    const is = new Map(now.map((detachment) => [detachment.id, detachment]))
    for (const detachment of now) {
      const old = was.get(detachment.id)
      if (!old) changes.added.push(`${book}: ${detachment.name} (${detachment.id})`)
      else {
        if (old.name !== detachment.name) changes.renamed.push(`${book}: ${old.name} -> ${detachment.name} (${detachment.id})`)
        if (old.disposition !== detachment.disposition)
          changes.disposition.push(`${book}: ${detachment.name} ${old.disposition} -> ${detachment.disposition}`)
      }
    }
    for (const detachment of then) if (!is.has(detachment.id)) changes.removed.push(`${book}: ${detachment.name} (${detachment.id})`)
    const order = (list: typeof now) =>
      list
        .filter((detachment) => was.has(detachment.id) && is.has(detachment.id))
        .map(({ id }) => id)
        .join()
    if (order(now) !== order(then)) changes.reordered.push(book)
  }
  report.counts = Object.fromEntries(Object.entries(changes).map(([kind, list]) => [kind, list.length]))
  report.changes = changes
}
console.log(JSON.stringify(report, null, 2))
