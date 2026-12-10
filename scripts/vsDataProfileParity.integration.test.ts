import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { vsDataJoinsOf, vsDataProfileParity } from './lib/vsDataProfileParity'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// F1 checks off its VS Data gaps against this list, so a row it drops hides a datasheet still on the catalogue's lines.
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the VS Data profile fallback list', () => {
  let fallbacksOf: (runtime: LoadedCatalogue) => ReturnType<typeof vsDataProfileParity>['fallbacks']

  beforeAll(() => {
    const { catalogue } = sharedSnapshot(directory)
    const base = readCatalogueComposition(path.resolve(directory))?.editions.find((entry) => entry.base)
    if (!catalogue.vsProfiles || !base) throw new Error('The snapshot’s current rules version reads no VS Data lines')
    // One book keeps each run short: the whole catalogue takes about 25 s a run in CI, near the test timeout.
    const necrons = [...catalogue.index.catalogues.values()].find((book) => book.name === 'Xenos - Necrons')
    if (!necrons) throw new Error('The snapshot has no Necrons book')
    const index = { ...catalogue.index, catalogues: new Map([[necrons.id, necrons]]) }
    const loaded = { ...catalogue, index, vsProfiles: catalogue.vsProfiles }
    const joins = vsDataJoinsOf(path.resolve(directory), base)
    fallbacksOf = (runtime) => vsDataProfileParity({ loaded, runtime, ...joins }).fallbacks
  })

  it('names a characteristic a matched VS Data line leaves out', () => {
    // VS Data prints the Crucible Hyperscientist's line without its movement, so the datasheet keeps the catalogue's. Once
    // a release prints it, the list is right to drop the row: take another left-out characteristic from the script's list.
    expect(fallbacksOf(sharedSnapshot(directory).catalogue)).toContainEqual(
      expect.objectContaining({
        book: 'Xenos - Necrons',
        datasheet: 'Hyperscientist [Crucible]',
        profile: 'Hyperscientist',
        reason: 'unit: its VS Data line leaves out movement',
      }),
    )
  })

  it('lists nothing for a rules version whose datasheets read no VS Data lines', () => {
    expect(fallbacksOf({ ...sharedSnapshot(directory).catalogue, vsProfiles: undefined })).toBeNull()
  })
})
