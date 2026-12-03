import fs from 'node:fs'
import { expect, it } from 'vitest'
import { loadEditionCanonicalCatalogues } from '../src/server/canonicalCatalogue'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { datasheetIn } from '../src/shared/catalogue'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const ultramarines = '4029-9237-e8db-af55'
const retiredUltramarines = 'legacy-profiles~a603-5039-f08d-e841'

const coreOf = (loaded: LoadedCatalogue, catalogueId: string, name: string) => {
  const entryId = [...(loaded.index.datasheets.get(catalogueId) ?? [])].find((id) => datasheetIn(loaded, catalogueId, id)?.name === name)!
  return datasheetIn(loaded, catalogueId, entryId)!
    .abilities.filter((ability) => ability.kind === 'core')
    .map((ability) => ability.name)
}

// A retired rules version reads as it was played: VS Data's typed core values apply from the current rules version on.
it.skipIf(!fs.existsSync(directory))(
  "keeps Roboute Guilliman's Feel No Pain to the rules version whose datasheet prints it",
  () => {
    const { catalogue } = sharedSnapshot(directory)
    const loaded = catalogueEditionLoaders(
      directory,
      () => catalogue,
      () => null,
    ).catalogueFor(retiredUltramarines)!
    const feelNoPain = (names: string[]) => names.filter((name) => name.startsWith('Feel No Pain'))
    expect({
      retired: feelNoPain(coreOf(loaded, retiredUltramarines, 'Roboute Guilliman')),
      current: feelNoPain(coreOf(catalogue, ultramarines, 'Roboute Guilliman')),
    }).toEqual({ retired: [], current: ['Feel No Pain 5+'] })
  },
  180_000,
)

// Reference pages and offline bundles serve a retired rules version's packaged catalogue, compiled when the snapshot was
// published; one compiled before the retirement guard must not pass for current.
it.skipIf(!fs.existsSync(directory))(
  'serves the retired Ultramarines catalogue with no Feel No Pain on Roboute Guilliman or Captain Titus',
  async () => {
    const { catalogue, rules } = sharedSnapshot(directory)
    const served = await catalogueEditionLoaders(
      directory,
      () => catalogue,
      () => rules,
    ).canonicalForRequest(retiredUltramarines)
    // The packaged edition itself, as the snapshot published it, not one the loader compiled because it was absent or stale.
    expect(served).toEqual(loadEditionCanonicalCatalogues(directory).get('legacy-profiles:'))
    const feelNoPain = (name: string) => {
      const sheets = served!.datasheets.filter((sheet) => sheet.catalogueId === retiredUltramarines && sheet.name === name)
      return sheets.length
        ? sheets.flatMap((sheet) =>
            sheet.abilities.filter((ability) => ability.name.startsWith('Feel No Pain')).map((ability) => ability.name),
          )
        : null
    }
    expect({ guilliman: feelNoPain('Roboute Guilliman'), titus: feelNoPain('Captain Titus') }).toEqual({ guilliman: [], titus: [] })
  },
  300_000,
)
