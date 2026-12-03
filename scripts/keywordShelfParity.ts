import path from 'node:path'
import { parseArgs } from 'node:util'
import { nameOf } from '../src/core/catalogue'
import { listedDatasheets, groupOfEntry, shelfOfNames } from '../src/shared/cataloguePicker'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

/**
 * Report-only, for #2007's shelves after the switch: VS Data has no role field, so this holds the shelf a datasheet's VS
 * Data keywords would give it, its unit's and its models' together, with VS Data's BEASTS read as BEAST (`shelfOfNames`,
 * the order VS-only units already shelve by: Epic Hero, Character, Battleline, Dedicated Transport, then the first other)
 * against the shelf the catalogue's primary category gives it today, for every
 * datasheet a book lists (Legends and Crucible included) that the current rules version reads as a record. Counts each
 * datasheet once however many books list it. Prints JSON; writes nothing.
 *
 *   pnpm exec tsx scripts/keywordShelfParity.ts [catalogue directory]
 */
const { positionals } = parseArgs({ allowPositionals: true })
const directory = path.resolve(positionals[0] ?? 'catalogue-data')
const { catalogue: loaded } = loadSnapshot(directory)
if (!loaded.vs) throw new Error(`${directory} has no current VS Data read model`)
const vs = loaded.vs

const seen = new Set<string>()
const byShelf = new Map<string, { datasheets: number; matched: number }>()
const pairs = new Map<string, { count: number; examples: string[] }>()
let withoutRecord = 0
for (const [book] of loaded.index.catalogues)
  for (const { id, entry } of listedDatasheets(loaded, book, { nonMatchedPlay: true })) {
    if (seen.has(id)) continue
    seen.add(id)
    const unit = vs.saved.unit(book, id)
    const record = unit ? vs.definitions.get('unit', unit) : undefined
    if (!record) {
      withoutRecord += 1
      continue
    }
    const today = groupOfEntry(loaded.index, id)
    // A Character's or Epic Hero's keyword can sit on its models rather than its unit; VS Data spells Beasts in the plural.
    const keywords = [...record.data.keywords, ...vs.definitions.modelsOf(record.id).flatMap((model) => model.data.keywords ?? [])]
    const derived = shelfOfNames(keywords.map((keyword) => (keyword === 'BEASTS' ? 'BEAST' : keyword)))
    const shelf = byShelf.get(today) ?? { datasheets: 0, matched: 0 }
    shelf.datasheets += 1
    if (today === derived) shelf.matched += 1
    byShelf.set(today, shelf)
    if (today === derived) continue
    const pair = pairs.get(`${today} -> ${derived}`) ?? { count: 0, examples: [] }
    pair.count += 1
    if (pair.examples.length < 5) pair.examples.push(nameOf(entry, loaded.index.definitions))
    pairs.set(`${today} -> ${derived}`, pair)
  }

const shelves = [...byShelf].toSorted(([, left], [, right]) => right.datasheets - left.datasheets)
const total = shelves.reduce((sum, [, { datasheets }]) => sum + datasheets, 0)
const matched = shelves.reduce((sum, [, shelf]) => sum + shelf.matched, 0)
console.log(
  JSON.stringify(
    {
      rulesVersion: vs.rulesVersion,
      datasheets: total,
      matched,
      mismatched: total - matched,
      withoutRecord,
      byShelf: Object.fromEntries(shelves.map(([name, shelf]) => [name, { ...shelf, mismatched: shelf.datasheets - shelf.matched }])),
      mismatches: Object.fromEntries([...pairs].toSorted(([, left], [, right]) => right.count - left.count)),
    },
    null,
    2,
  ),
)
