import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { nameOf } from '../src/core/catalogue'
import { nonMatchedPlayKind } from '../src/core/name'
import { datasheetsOf } from '../src/shared/catalogueIndex'
import { unitsIn } from '../src/shared/cataloguePicker'
import { isOfferedToLists } from '../src/shared/vsDataPicks'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

/**
 * Report-only, for P07a: what players see of the current rules version's datasheets, so two checkouts can be compared.
 * For every book it records the builder's datasheets in matched play and with Legends and Crucible, and the faction
 * reference list's, each with the Legends or Crucible kind the filters read (units only VS Data defines included), and
 * whether a list may take each one (the 31-unit gate). It also holds each VS Data record's Legends and Crucible flags
 * against the suffix of every catalogue name that reads as it. Run it on the base checkout with `--out`, then on the branch
 * with that file as `--against`, from the same catalogue directory; it prints JSON and writes only `--out`.
 *
 *   pnpm exec tsx scripts/vsVisibilityParity.ts [catalogue directory] [--out <file>] [--against <file>]
 */
const { values, positionals } = parseArgs({ options: { out: { type: 'string' }, against: { type: 'string' } }, allowPositionals: true })
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const { catalogue: loaded } = loadSnapshot(directory)

const SURFACES = {
  'builder, matched play': { nonMatchedPlay: false },
  'builder, Legends and Crucible': { nonMatchedPlay: true },
  'faction reference list': { factionCards: true, nonMatchedPlay: true },
} as const
type Seen = Record<string, Record<string, Record<string, string | null>>>

// What a player sees: by surface, book and datasheet, the kind the filters read, or null for a matched-play one.
const seen: Seen = {}
const gate: Record<string, Record<string, boolean>> = {}
for (const [book, { name: bookName }] of loaded.index.catalogues) {
  if (!datasheetsOf(loaded.index, book).size) continue
  for (const [surface, options] of Object.entries(SURFACES)) {
    const kinds = ((seen[surface] ??= {})[bookName] ??= {})
    for (const unit of unitsIn(loaded, book, '', options)) kinds[unit.id] = unit.nonMatchedPlay ?? null
  }
  for (const id of Object.keys(seen['builder, Legends and Crucible']?.[bookName] ?? {}))
    (gate[bookName] ??= {})[id] = isOfferedToLists(loaded, book, id)
}

// Each record's flags against the name every datasheet reading as it carries.
const marks: { book: string; id: string; name: string; suffix: string | null; legends: boolean; crucible: boolean }[] = []
if (loaded.vs)
  for (const [book, { name: bookName }] of loaded.index.catalogues)
    for (const id of datasheetsOf(loaded.index, book)) {
      const entry = loaded.index.definitions.get(id)
      const unit = loaded.vs.saved.unit(book, id)
      const record = unit ? loaded.vs.definitions.get('unit', unit) : undefined
      if (!entry || !record) continue
      const name = nameOf(entry, loaded.index.definitions)
      const suffix = nonMatchedPlayKind(name)
      const legends = Boolean(record.data.legends)
      const crucible = Boolean(record.data.crucible)
      if (legends !== (suffix === 'legends') || crucible !== (suffix === 'crucible'))
        marks.push({ book: bookName, id, name, suffix, legends, crucible })
    }

if (values.out) fs.writeFileSync(path.resolve(values.out), JSON.stringify({ seen, gate }), { mode: 0o600 })

const report: Record<string, unknown> = {
  rulesVersion: loaded.vs?.rulesVersion ?? null,
  records: loaded.vs
    ? {
        units: loaded.vs.definitions.all('unit').length,
        legends: loaded.vs.definitions.all('unit').filter((unit) => unit.data.legends).length,
        crucible: loaded.vs.definitions.all('unit').filter((unit) => unit.data.crucible).length,
      }
    : null,
  shown: Object.fromEntries(
    Object.entries(seen).map(([surface, books]) => [surface, Object.values(books).reduce((sum, ids) => sum + Object.keys(ids).length, 0)]),
  ),
  marksDisagreeing: marks.length,
  marks,
}
if (values.against) {
  const before = JSON.parse(fs.readFileSync(path.resolve(values.against), 'utf8')) as {
    seen: Seen
    gate: Record<string, Record<string, boolean>>
  }
  const changes: Record<string, { added: string[]; removed: string[]; kindChanged: string[] }> = {}
  for (const surface of Object.keys(SURFACES)) {
    const change = { added: [] as string[], removed: [] as string[], kindChanged: [] as string[] }
    const now = seen[surface] ?? {}
    const then = before.seen[surface] ?? {}
    for (const book of new Set([...Object.keys(now), ...Object.keys(then)]))
      for (const id of new Set([...Object.keys(now[book] ?? {}), ...Object.keys(then[book] ?? {})])) {
        const was = then[book]?.[id]
        const is = now[book]?.[id]
        if (was === undefined) change.added.push(`${book}: ${id} (${is ?? 'matched play'})`)
        else if (is === undefined) change.removed.push(`${book}: ${id} (${was ?? 'matched play'})`)
        else if (was !== is) change.kindChanged.push(`${book}: ${id} ${was ?? 'matched play'} -> ${is ?? 'matched play'}`)
      }
    changes[surface] = change
  }
  const gateChanged = Object.entries(gate).flatMap(([book, ids]) =>
    Object.entries(ids).flatMap(([id, offered]) =>
      before.gate[book]?.[id] !== undefined && before.gate[book][id] !== offered
        ? [`${book}: ${id} ${before.gate[book][id]} -> ${offered}`]
        : [],
    ),
  )
  report.changes = Object.fromEntries(
    Object.entries(changes).map(([surface, change]) => [
      surface,
      { counts: { added: change.added.length, removed: change.removed.length, kindChanged: change.kindChanged.length }, ...change },
    ]),
  )
  report.gateChanged = gateChanged
}
console.log(JSON.stringify(report, null, 2))
