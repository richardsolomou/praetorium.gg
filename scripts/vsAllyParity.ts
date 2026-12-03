import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { loadSnapshotWithRules } from './lib/catalogueSnapshotLoad'

/**
 * Report-only, for P07c: the allies every book's unit picker shows, in the order players see them, each by its entry ID,
 * name and the source it is shown under, so two checkouts can be compared. It reads what the builder's picker is served
 * (`pickerUnitsFor`: Legends and Crucible shown, the units no list may take left out, sources by their display names).
 * Run it on the base checkout with `--out`, then on the branch with that file as `--against`, from the same catalogue
 * directory. A base checkout without this script takes a copy of it in its `scripts/` directory: it reads only
 * `pickerUnitsFor`, which both sides have. Prints JSON and writes only `--out`.
 *
 *   pnpm exec tsx scripts/vsAllyParity.ts [catalogue directory] [--out <file>] [--against <file>]
 */
const { values, positionals } = parseArgs({ options: { out: { type: 'string' }, against: { type: 'string' } }, allowPositionals: true })
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const { catalogue: loaded, rules } = loadSnapshotWithRules(directory)

type Ally = { id: string; name: string; source: string }
type Shown = Record<string, Ally[]>
const shown: Shown = {}
for (const [book, { name }] of loaded.index.catalogues) {
  const allies = pickerUnitsFor(loaded, rules, book, '').flatMap((unit) =>
    unit.alliedFaction ? [{ id: unit.id, name: unit.name, source: unit.alliedFaction }] : [],
  )
  if (allies.length) shown[name] = allies
}
if (values.out) fs.writeFileSync(path.resolve(values.out), JSON.stringify({ shown }), { mode: 0o600 })

/** The sources in the order the picker first shows each. */
const sourcesOf = (allies: readonly Ally[]) => [...new Set(allies.map((ally) => ally.source))]

const report: Record<string, unknown> = {
  books: Object.keys(shown).length,
  allies: Object.values(shown).reduce((sum, list) => sum + list.length, 0),
}
if (values.against) {
  const before = (JSON.parse(fs.readFileSync(path.resolve(values.against), 'utf8')) as { shown: Shown }).shown
  const changes = {
    added: [] as string[],
    removed: [] as string[],
    relabelled: [] as string[],
    reordered: [] as string[],
  }
  const labels = new Map<string, number>()
  const sameSet: string[] = []
  for (const book of [...new Set([...Object.keys(shown), ...Object.keys(before)])].toSorted()) {
    const now = shown[book] ?? []
    const then = before[book] ?? []
    const was = new Map(then.map((ally) => [ally.id, ally]))
    const is = new Map(now.map((ally) => [ally.id, ally]))
    for (const ally of now) {
      const old = was.get(ally.id)
      if (!old) changes.added.push(`${book}: ${ally.name} (${ally.id}) from ${ally.source}`)
      else if (old.source !== ally.source) {
        const pair = `${old.source} -> ${ally.source}`
        labels.set(pair, (labels.get(pair) ?? 0) + 1)
      }
    }
    for (const ally of then) if (!is.has(ally.id)) changes.removed.push(`${book}: ${ally.name} (${ally.id}) from ${ally.source}`)
    if (now.every((ally) => was.has(ally.id)) && then.every((ally) => is.has(ally.id))) sameSet.push(book)
    // The order of the units both sides show, each source group read under its current label so a relabel alone isn't
    // counted as a move.
    const kept = (list: readonly Ally[]) =>
      list
        .filter((ally) => was.has(ally.id) && is.has(ally.id))
        .map(({ id }) => id)
        .join()
    if (kept(now) !== kept(then))
      changes.reordered.push(
        `${book}: ${sourcesOf(then.filter((ally) => is.has(ally.id))).join(' | ')} => ${sourcesOf(now.filter((ally) => was.has(ally.id))).join(' | ')}`,
      )
  }
  changes.relabelled = [...labels].map(([pair, count]) => `${pair} (${count})`).toSorted()
  report.sameSet = sameSet.length
  report.counts = Object.fromEntries(Object.entries(changes).map(([kind, list]) => [kind, list.length]))
  report.changes = changes
}
console.log(JSON.stringify(report, null, 2))
