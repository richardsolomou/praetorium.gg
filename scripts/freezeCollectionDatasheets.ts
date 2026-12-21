import fs from 'node:fs'
import path from 'node:path'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { collectionDatasheetsSchema } from '../src/server/collectionUnits'
import { holdsNoBsdataBooks } from '../src/shared/vsDataOffers'
import { loadSnapshotWithRules } from './lib/catalogueSnapshotLoad'

/**
 * Adds to `catalogue/legacy-ids/collection-datasheets.json` the datasheets a collection files under each book, by the book
 * ID and the entry ID a collection saves, as the server lists them from the BSData tree (`collectionUnits`). A catalogue
 * with no tree files a saved entry under the same book from it (`collectionUnitsFor`), since VS Data's records can't say
 * which book's page a datasheet several books offer was filed under. Each book's datasheets keep the order its shelf lists
 * them in, the army's own before its allies. The map is append-only: an entry it files under a book stays there, and a new
 * one goes after the book's others.
 *
 *   pnpm exec tsx scripts/freezeCollectionDatasheets.ts [catalogue directory]
 */
const directory = path.resolve(process.argv[2] ?? 'catalogue-data')
const { catalogue, rules } = loadSnapshotWithRules(directory)
if (holdsNoBsdataBooks(catalogue)) throw new Error(`${directory} holds no BSData tree to freeze the collection's datasheets from`)

const file = path.resolve('catalogue/legacy-ids/collection-datasheets.json')
const frozen = fs.existsSync(file) ? collectionDatasheetsSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).books : {}
const books = new Map(Object.entries(frozen).map(([book, ids]) => [book, new Set(ids)]))
let added = 0
for (const shelf of catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
).collectionUnits()) {
  // Saved collections name a datasheet alone, so a book is filed by its own ID, without the rules version it loads under.
  const book = shelf.catalogueId.slice(shelf.catalogueId.indexOf('~') + 1)
  const ids = books.get(book) ?? new Set<string>()
  for (const unit of shelf.units)
    if (!ids.has(unit.id)) {
      ids.add(unit.id)
      added++
    }
  books.set(book, ids)
}
const sorted = Object.fromEntries([...books].toSorted(([left], [right]) => (left < right ? -1 : 1)).map(([book, ids]) => [book, [...ids]]))
fs.writeFileSync(file, `${JSON.stringify({ format: 'praetorium.collection-datasheets.v1', books: sorted }, null, 2)}\n`)
console.log(`${books.size} books, ${added} datasheets added, ${Object.values(sorted).flat().length} in ${file}`)
