import path from 'node:path'
import { parseArgs } from 'node:util'
import { nameOf } from '../src/core/catalogue'
import { nonMatchedPlayKind } from '../src/core/name'
import { datasheetsOf } from '../src/shared/catalogueIndex'
import { listedDatasheets } from '../src/shared/cataloguePicker'
import { vsUnitIdOf } from '../src/shared/vsDataBuild'
import { isOfferedToLists } from '../src/shared/vsDataPicks'
import unoffered from '../src/shared/vsUnofferedUnits.json' with { type: 'json' }
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

/**
 * Report-only, for P07a: how the current rules version's datasheet visibility differs when it is read from VS Data's
 * records (`loaded.vs`) rather than the catalogue. For every book it lists the datasheets a list may take both ways, with
 * and without Legends and Crucible, and the units no list may take both ways; then it holds each record's Legends and
 * Crucible flags against the suffix of every catalogue name that reads as it. Prints JSON; writes nothing.
 *
 *   pnpm exec tsx scripts/vsVisibilityParity.ts [catalogue directory]
 */
const { positionals } = parseArgs({ allowPositionals: true })
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const { catalogue: loaded } = loadSnapshot(directory)
if (!loaded.vs) throw new Error(`${directory} has no current VS Data read model`)
const vs = loaded.vs
// The catalogue's reading: the same loaded catalogue without the records, so names decide Legends and Crucible.
const byName = { ...loaded, vs: undefined }
const unofferedBefore = new Set((unoffered as Record<string, string[]>)[loaded.vsRoster?.rulesVersion ?? ''] ?? [])

type Difference = { book: string; id: string; name: string; legends: boolean; crucible: boolean }
const listed = {
  matched: { added: [] as Difference[], removed: [] as Difference[] },
  all: { added: [] as Difference[], removed: [] as Difference[] },
}
const gate: { book: string; id: string; name: string; before: boolean; after: boolean }[] = []
const marks: { book: string; id: string; name: string; suffix: string | null; legends: boolean; crucible: boolean }[] = []
const records = { legends: new Set<string>(), crucible: new Set<string>() }
const suffixed = { legends: 0, crucible: 0 }

const recordOf = (book: string, id: string) => {
  const unit = vs.saved.unit(book, id)
  return unit ? vs.definitions.get('unit', unit) : undefined
}
const difference = (book: string, id: string): Difference => {
  const record = recordOf(book, id)
  const entry = loaded.index.definitions.get(id)
  return {
    book,
    id,
    name: entry ? nameOf(entry, loaded.index.definitions) : id,
    legends: Boolean(record?.data.legends),
    crucible: Boolean(record?.data.crucible),
  }
}

for (const [book, { name: bookName }] of loaded.index.catalogues) {
  const datasheets = [...datasheetsOf(loaded.index, book)]
  if (!datasheets.length) continue
  for (const [key, nonMatchedPlay] of [
    ['matched', false],
    ['all', true],
  ] as const) {
    const before = new Set(listedDatasheets(byName, book, { nonMatchedPlay }).map(({ id }) => id))
    const after = new Set(listedDatasheets(loaded, book, { nonMatchedPlay }).map(({ id }) => id))
    for (const id of after) if (!before.has(id)) listed[key].added.push(difference(bookName, id))
    for (const id of before) if (!after.has(id)) listed[key].removed.push(difference(bookName, id))
  }
  for (const id of datasheets) {
    const entry = loaded.index.definitions.get(id)
    if (!entry) continue
    const name = nameOf(entry, loaded.index.definitions)
    const before = !unofferedBefore.has(vsUnitIdOf(loaded, book, id) ?? '')
    const after = isOfferedToLists(loaded, book, id)
    if (before !== after) gate.push({ book: bookName, id, name, before, after })
    const record = recordOf(book, id)
    const suffix = nonMatchedPlayKind(name)
    if (suffix) suffixed[suffix] += 1
    if (!record) continue
    if (record.data.legends) records.legends.add(record.id)
    if (record.data.crucible) records.crucible.add(record.id)
    const legends = Boolean(record.data.legends)
    const crucible = Boolean(record.data.crucible)
    if (legends !== (suffix === 'legends') || crucible !== (suffix === 'crucible'))
      marks.push({ book: bookName, id, name, suffix, legends, crucible })
  }
}

const allUnits = vs.definitions.all('unit')
console.log(
  JSON.stringify(
    {
      rulesVersion: vs.rulesVersion,
      records: {
        units: allUnits.length,
        legends: allUnits.filter((unit) => unit.data.legends).length,
        crucible: allUnits.filter((unit) => unit.data.crucible).length,
        legendsReadByADatasheet: records.legends.size,
        crucibleReadByADatasheet: records.crucible.size,
      },
      catalogueNames: suffixed,
      listed: {
        matched: { added: listed.matched.added.length, removed: listed.matched.removed.length },
        all: { added: listed.all.added.length, removed: listed.all.removed.length },
      },
      gateChanged: gate.length,
      marksDisagreeing: marks.length,
      details: { listed, gate, marks },
    },
    null,
    2,
  ),
)
