// The current rules version's entry IDs (what rosterImports' `known` reads against): frozen coverage by kind.
import { nameOf, resolve } from '../../src/core/catalogue'
import { loadCatalogue } from '../../src/server/catalogueIndex'
import { legacyImportIds, legacyModels } from '../../src/server/legacyNames'
const loaded = loadCatalogue('catalogue-data')!
const unnamed: string[] = []
const byType = new Map<string, number>()
let nameDiffers = 0, modelDiffers = 0, total = 0
for (const [id, definition] of loaded.index.definitions) {
  total++
  const frozen = legacyImportIds.datasheetNames.get(id) ?? legacyImportIds.entryNames.get(id)
  const type = resolve(definition, loaded.index).type ?? 'none'
  if (!frozen) { unnamed.push(`${nameOf(definition, loaded.index.definitions)} (${type}) ${id}`); byType.set(type, (byType.get(type) ?? 0) + 1); continue }
  if (frozen.at(-1) !== nameOf(definition, loaded.index.definitions)) nameDiffers++
  if (legacyModels.has(id) !== (type === 'model')) modelDiffers++
}
console.log({ total, unnamed: unnamed.length, byType: Object.fromEntries(byType), nameDiffers, modelDiffers })
console.log(unnamed.slice(0, 30).join('\n'))
