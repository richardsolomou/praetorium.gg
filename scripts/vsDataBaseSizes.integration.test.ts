import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { datasheetIn } from '../src/shared/catalogue'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// A datasheet another book prints has an entry no VS Data alias names; the loader joins it by the frozen units map.
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a shared datasheet’s base size', () => {
  let loaded: LoadedCatalogue

  beforeAll(() => {
    ;({ catalogue: loaded } = sharedSnapshot(directory))
  })

  it('is its VS Data unit’s in the book that borrows it, as in the book that defines it', () => {
    // Tech-Priest Dominus: Imperial Knights' entry fbfe-7348-5b36-ac1e, Adeptus Mechanicus' a548-ba7d-175a-e8b2.
    const borrowed = datasheetIn(loaded, '25dd-7aa0-6bf4-f2d5', 'fbfe-7348-5b36-ac1e')?.baseSize
    const own = datasheetIn(loaded, '77b9-2f66-3f9b-5cf3', 'a548-ba7d-175a-e8b2')?.baseSize
    expect({ borrowed, own }).toEqual({ borrowed: own, own: expect.any(String) })
  })
})
