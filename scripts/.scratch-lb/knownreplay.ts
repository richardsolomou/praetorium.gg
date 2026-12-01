// New Recruit share links' `known(id)` over every entry ID of the current rules version: main's (frozen names, then the
// catalogue's) against this head's (frozen names only), name and model flag.
import fs from 'node:fs'
import { nameOf, resolve } from '../../src/core/catalogue'
import { loadCatalogue } from '../../src/server/catalogueIndex'
import { legacyImportIds, legacyModels } from '../../src/server/legacyNames'
const [entriesBase, datasheetsBase] = process.argv.slice(2)
const eb = JSON.parse(fs.readFileSync(entriesBase!, 'utf8'))
const db = JSON.parse(fs.readFileSync(datasheetsBase!, 'utf8'))
const baseNames = (id: string): string[] | undefined => db.names[id] ?? eb.names[id]
const baseModels = new Set<string>(eb.models)
const loaded = loadCatalogue('catalogue-data')!
const before = (id: string) => {
  const name = baseNames(id)?.at(-1)
  if (name !== undefined) return { name, model: baseModels.has(id) }
  const definition = loaded.index.definitions.get(id)
  return definition && { name: nameOf(definition, loaded.index.definitions), model: resolve(definition, loaded.index).type === 'model' }
}
const after = (id: string) => {
  const name = (legacyImportIds.datasheetNames.get(id) ?? legacyImportIds.entryNames.get(id))?.at(-1)
  return name === undefined ? undefined : { name, model: legacyModels.has(id) }
}
let same = 0
const differ: string[] = []
for (const id of loaded.index.definitions.keys()) {
  const b = JSON.stringify(before(id) ?? null), a = JSON.stringify(after(id) ?? null)
  if (a === b) same++
  else differ.push(`${id}: ${b} -> ${a}`)
}
console.log({ entries: loaded.index.definitions.size, same, differ: differ.length }, differ.slice(0, 10))
