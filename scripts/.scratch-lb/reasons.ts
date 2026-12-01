import fs from 'node:fs'
import path from 'node:path'
import { CORPUS_ROOT, SOURCES } from '../lib/importCorpusSources'
import { importCorpusLists } from '../lib/importCorpusLists'
const { lists } = importCorpusLists(SOURCES.map((s) => path.join(CORPUS_ROOT, s)), {}, path.resolve('catalogue-data'))
const out: Record<string, { book: string | null; unknown: string[]; unplaced: string[] }> = {}
for (const { listing, imported } of lists)
  out[listing.list] = {
    book: imported.catalogueId,
    unknown: imported.unknown.map((u) => `${u.name} :: ${u.reason}`),
    unplaced: imported.unplaced.flatMap((u) => u.choices.map((c) => `${u.unit}: ${c.name} :: ${c.reason}`)),
  }
fs.writeFileSync(process.argv[2]!, JSON.stringify(out))
console.log(Object.keys(out).length, 'lists')
