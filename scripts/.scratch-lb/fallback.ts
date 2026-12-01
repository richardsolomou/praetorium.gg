// Head-only: corpus reasons and book (as reasons.ts), plus every ID the reach read the catalogue's own name for.
import fs from 'node:fs'
import path from 'node:path'
import { CORPUS_ROOT, SOURCES } from '../lib/importCorpusSources'
import type { Listing } from '../lib/importCorpusSources'
import { loadCatalogueHistory } from '../../src/server/catalogueHistory'
import { removedNamesOf } from '../../src/shared/importMismatch'
import { loadCatalogueTranslations } from '../../src/server/catalogueTranslations'
import { importRosterFile } from '../../src/shared/rosterFiles'
import { importVsMaps } from '../../src/server/importVsMaps'
import { loadSnapshot } from '../lib/catalogueSnapshotLoad'
import { importReachOf } from '../../src/shared/rosterFiles'
import { editionDirectory, readCatalogueComposition } from '../../src/server/catalogueComposition'
import { loadCatalogue } from '../../src/server/catalogueIndex'
import { legacyImportIds } from '../../src/server/legacyNames'
import { storedNames } from '../../src/shared/importNames'
const dir = path.resolve('catalogue-data')
// Count fallback reads during the corpus run: the reach is cached per loaded catalogue, so patch the one imports use.
const { catalogue, rules } = loadSnapshot(dir)
const reach = importReachOf(catalogue!)
const read = reach.catalogueName
const hits = new Map<string, number>()
;(reach as { catalogueName: typeof read }).catalogueName = (id) => {
  hits.set(id, (hits.get(id) ?? 0) + 1)
  return read(id)
}
// As importCorpusLists reads the corpus, against this one loaded catalogue.
const seen = new Set<string>()
const files = SOURCES.map((s) => path.join(CORPUS_ROOT, s)).flatMap((directory) => {
  const indexFile = path.join(directory, 'index.json')
  const listed: Listing[] = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, 'utf8')) : []
  const byId = new Map(listed.map((listing) => [listing.list, listing]))
  return fs.readdirSync(directory).filter((name) => name.endsWith('.txt')).map((name) => name.slice(0, -4)).flatMap((id) => {
    const file = fs.readFileSync(path.join(directory, `${id}.txt`), 'utf8')
    const text = file.replace(/\s+/g, ' ').trim().toLowerCase()
    if (seen.has(text)) return []
    seen.add(text)
    return [{ listing: byId.get(id) ?? { list: id }, file }]
  })
})
const translations = loadCatalogueTranslations(dir)
const removed = removedNamesOf(loadCatalogueHistory(dir) ?? [])
const vsMaps = importVsMaps()
const lists = files.map(({ listing, file }) => ({ listing, imported: importRosterFile({ file }, catalogue, undefined, rules, translations, removed, vsMaps) }))
const out: Record<string, { book: string | null; unknown: string[]; unplaced: string[] }> = {}
for (const { listing, imported } of lists)
  out[listing.list] = {
    book: imported.catalogueId,
    unknown: imported.unknown.map((u) => `${u.name} :: ${u.reason}`),
    unplaced: imported.unplaced.flatMap((u) => u.choices.map((c) => `${u.unit}: ${c.name} :: ${c.reason}`)),
  }
fs.writeFileSync(process.argv[2]!, JSON.stringify(out))
console.log(Object.keys(out).length, 'lists;', 'fallback IDs read in corpus run:', hits.size, [...hits].slice(0, 10))
// Statically: every ID each rules version's reach can name that the frozen maps hold no name for.
for (const entry of readCatalogueComposition(dir)!.editions) {
  const loaded = entry.base ? loadCatalogue(dir) : loadCatalogue(editionDirectory(dir, entry), entry.edition)
  if (!loaded) continue
  const r = importReachOf(loaded)
  const missing = new Set<string>()
  for (const faction of loaded.factions) {
    if (!legacyImportIds.bookNames.get(faction.id) && !legacyImportIds.bookNames.get(faction.id.slice(faction.id.indexOf('~') + 1))) missing.add(`book ${faction.id}`)
    for (const id of r.entriesOf(faction.id))
      if (!storedNames(legacyImportIds.datasheetNames, loaded, id) && !storedNames(legacyImportIds.entryNames, loaded, id)) missing.add(id)
  }
  console.log(entry.edition.id, entry.base ? 'base' : '', 'vsRoster', Boolean(loaded.vsRoster), 'IDs without frozen names', missing.size, [...missing].slice(0, 5).map((id) => `${id}=${r.catalogueName(id.replace(/^book /, ''))}`).join('; '))
}
