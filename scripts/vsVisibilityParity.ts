import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { nameOf } from '../src/core/catalogue'
import { nonMatchedPlayKind } from '../src/core/name'
import { datasheetsOf, isReferenceDatasheet } from '../src/shared/catalogueIndex'
import { unitsIn } from '../src/shared/cataloguePicker'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

/**
 * Report-only, for P07a: what players finally see of the current rules version's datasheets, so two checkouts can be
 * compared. For every book it records the builder's units as the picker serves them (`pickerUnitsFor`, after the
 * `isOfferedToLists` gate, Legends and Crucible included as the builder fetches them) and the faction reference list's (after
 * `isReferenceDatasheet`), each with the Legends or Crucible kind its filter reads (units only VS Data defines included).
 * It also holds each VS Data record's Legends and Crucible flags against the suffix of every catalogue name that reads as
 * it. Prints JSON and writes only `--out`.
 *
 * Run it on the base checkout with `--out`, then on the branch with that file as `--against`, from the same catalogue
 * directory. A base checkout without this script takes a copy of it in its `scripts/` directory: it reads only
 * `pickerUnitsFor`, `unitsIn` and `isReferenceDatasheet`, which both sides have.
 *
 *   pnpm exec tsx scripts/vsVisibilityParity.ts [catalogue directory] [--out <file>] [--against <file>]
 */
const { values, positionals } = parseArgs({ options: { out: { type: 'string' }, against: { type: 'string' } }, allowPositionals: true })
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const { catalogue: loaded } = loadSnapshot(directory)

const SURFACES = {
  builder: (book: string) => pickerUnitsFor(loaded, null, book, ''),
  'faction reference list': (book: string) =>
    unitsIn(loaded, book, '', { factionCards: true, nonMatchedPlay: true }).filter((unit) => isReferenceDatasheet(loaded, book, unit.id)),
}
type Seen = Record<string, Record<string, Record<string, string | null>>>

// What a player sees: by surface, book and datasheet, the kind the filters read, or null for a matched-play one.
const seen: Seen = {}
for (const [book, { name: bookName }] of loaded.index.catalogues) {
  if (!datasheetsOf(loaded.index, book).size) continue
  for (const [surface, shown] of Object.entries(SURFACES)) {
    const kinds = ((seen[surface] ??= {})[bookName] ??= {})
    for (const unit of shown(book)) kinds[unit.id] = unit.nonMatchedPlay ?? null
  }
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

if (values.out) fs.writeFileSync(path.resolve(values.out), JSON.stringify({ seen }), { mode: 0o600 })

const report: Record<string, unknown> = {
  rulesVersion: loaded.vs?.rulesVersion ?? null,
  shown: Object.fromEntries(
    Object.entries(seen).map(([surface, books]) => [surface, Object.values(books).reduce((sum, ids) => sum + Object.keys(ids).length, 0)]),
  ),
  marksDisagreeing: marks.length,
  marks,
}
if (values.against) {
  const before = JSON.parse(fs.readFileSync(path.resolve(values.against), 'utf8')) as { seen: Seen }
  report.changes = Object.fromEntries(
    Object.keys(SURFACES).map((surface) => {
      const added: string[] = []
      const removed: string[] = []
      const kindChanged: string[] = []
      const now = seen[surface] ?? {}
      const then = before.seen[surface] ?? {}
      for (const book of new Set([...Object.keys(now), ...Object.keys(then)]))
        for (const id of new Set([...Object.keys(now[book] ?? {}), ...Object.keys(then[book] ?? {})])) {
          const was = then[book]?.[id]
          const is = now[book]?.[id]
          if (was === undefined) added.push(`${book}: ${id} (${is ?? 'matched play'})`)
          else if (is === undefined) removed.push(`${book}: ${id} (${was ?? 'matched play'})`)
          else if (was !== is) kindChanged.push(`${book}: ${id} ${was ?? 'matched play'} -> ${is ?? 'matched play'}`)
        }
      return [
        surface,
        { counts: { added: added.length, removed: removed.length, kindChanged: kindChanged.length }, added, removed, kindChanged },
      ]
    }),
  )
}
console.log(JSON.stringify(report, null, 2))
