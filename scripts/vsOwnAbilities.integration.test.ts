import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { datasheetIn } from '../src/shared/catalogue'
import { rosterDatasheetContext } from '../src/shared/rosterDatasheetContext'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const tau = 'd81a-61dd-6d27-a3ce'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a VS pick’s own ability the catalogue prints under an option', () => {
  let loaded: LoadedCatalogue

  beforeAll(() => {
    ;({ catalogue: loaded } = loadSnapshot(directory))
  })

  it('shows on its datasheet as one of the datasheet’s abilities', () => {
    const entryId = [...loaded.index.datasheets.get(tau)!].find((id) => loaded.index.definitions.get(id)?.name === 'Tidewall Shieldline')!
    const list = { catalogueId: tau, detachmentIds: [loaded.detachments.get(tau)!.options[0]!.id] }
    const picks = [{ entryId, vs: vsFirstPickOf(loaded, list, entryId) }]
    const context = rosterDatasheetContext(loaded, { ...list, picks, pickIndex: 0 })
    const sheet = datasheetIn(loaded, tau, entryId, context)
    expect(sheet?.abilities.find((ability) => ability.name === 'Tidewall Defence Platform')?.kind).toBe('datasheet')
  })
})
