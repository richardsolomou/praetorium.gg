// Every BSData entry ID any rules version defines: does the frozen map name it, and does its model flag match the catalogue's?
import { nameOf, resolve } from '../../src/core/catalogue'
import { editionDirectory, readCatalogueComposition } from '../../src/server/catalogueComposition'
import { loadCatalogue } from '../../src/server/catalogueIndex'
import { legacyImportIds, legacyModels } from '../../src/server/legacyNames'
const dir = 'catalogue-data'
const unnamed = new Map<string, string>(), modelDiffers = new Map<string, string>(), nameDiffers = new Map<string, string>()
let total = 0
const seen = new Set<string>()
for (const entry of readCatalogueComposition(dir)!.editions) {
  const loaded = entry.base ? loadCatalogue(dir) : loadCatalogue(editionDirectory(dir, entry), entry.edition)
  if (!loaded) continue
  for (const [id, definition] of loaded.index.definitions) {
    if (seen.has(id)) continue
    seen.add(id)
    total++
    const frozen = legacyImportIds.datasheetNames.get(id) ?? legacyImportIds.entryNames.get(id)
    const name = nameOf(definition, loaded.index.definitions)
    const model = resolve(definition, loaded.index).type === 'model'
    if (!frozen) { unnamed.set(id, `${entry.edition.id}: ${name} (${resolve(definition, loaded.index).type})`); continue }
    if (frozen.at(-1) !== name) nameDiffers.set(id, `${entry.edition.id}: frozen ${frozen.at(-1)} / catalogue ${name}`)
    if (legacyModels.has(id) !== model) modelDiffers.set(id, `${entry.edition.id}: ${name} frozen model ${legacyModels.has(id)} / catalogue ${model}`)
  }
  console.log(entry.edition.id, 'definitions so far', total, 'unnamed', unnamed.size)
}
const kinds = new Map<string, number>()
for (const v of unnamed.values()) { const k = v.match(/\((\w+)\)$/)?.[1] ?? '?'; kinds.set(k, (kinds.get(k) ?? 0) + 1) }
console.log({ total, unnamed: unnamed.size, byType: Object.fromEntries(kinds), nameDiffers: nameDiffers.size, modelDiffers: modelDiffers.size })
console.log('unnamed sample', [...unnamed.values()].slice(0, 15))
console.log('name differs sample', [...nameDiffers.values()].slice(0, 8))
console.log('model differs sample', [...modelDiffers.values()].slice(0, 8))
