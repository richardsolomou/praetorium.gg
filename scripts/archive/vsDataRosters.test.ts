import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { vsDataConstructionSchema, vsDataDefinitions, type VsDataDefinitions } from '../../src/core/vsDataConstruction'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { calculateRosterPrice, savedRosterPriceInput } from '../../src/shared/pricing'
import { loadSnapshot } from '../lib/catalogueSnapshotLoad'
import { legacyIds, vsRosterOf } from '../lib/vsDataRosters'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const spaceMarines = 'e0af-67df-9d63-8fb7'
const devastatorBrethren = '3bb2-fd56-d456-de75'
const ancient = 'cd69-af58-774-d387'
const honourOfVigilance = 'space-marines.devastator-brethren.honour-of-vigilance'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a saved roster read as VS Data', () => {
  let loaded: LoadedCatalogue
  let rules: ReturnType<typeof loadSnapshot>['rules']
  let definitions: VsDataDefinitions

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = loadSnapshot(directory))
    const file = path.join(directory, 'summaries', 'mfm-1-7.construction.json')
    definitions = vsDataDefinitions(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))))
  })

  it('reads a pick saved as VS Data as it was saved, Enhancement and all', () => {
    const vs = { models: { 'space-marines.ancient.ancient': 1 }, options: {}, enhancement: honourOfVigilance }
    const input = savedRosterPriceInput({
      catalogueId: spaceMarines,
      detachmentIds: [devastatorBrethren],
      disposition: null,
      limit: 2000,
      picks: [{ entryId: ancient, vs }],
    })
    const price = calculateRosterPrice(input, loaded, rules)!
    const { roster } = vsRosterOf(input, price, loaded, definitions, legacyIds(), null)
    expect(roster?.units).toEqual([{ unit: 'space-marines.ancient', ...vs }])
  })
})
