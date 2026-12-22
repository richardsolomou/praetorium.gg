import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsVsData } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsVsData(directory))('the units the picker offers a list', () => {
  let loaded: LoadedCatalogue
  beforeAll(() => {
    loaded = sharedSnapshot(directory).catalogue
  })

  // With no BSData tree, a unit builds only as a VS pick, and `vsNativeUnits.json` is written by hand: a unit a release
  // offers that the file leaves out shows in the picker but can't be added, as the Imperial Agents' Legends kill teams did.
  it('each start as a VS pick, in every book that offers them', () => {
    const unbuilt = loaded.factions.flatMap((book) =>
      pickerUnitsFor(loaded, null, book.id, '')
        .filter((unit) => !vsFirstPickOf(loaded, { catalogueId: book.id, detachmentIds: [] }, unit.id))
        .map((unit) => `${book.name}: ${unit.name}`),
    )
    expect(unbuilt).toEqual([])
  })
})
