import fs from 'node:fs'
import { expect, it } from 'vitest'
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
