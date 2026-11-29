import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { saveRosterSchema } from '../src/contracts/schemas'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const megaDread = 'vs:orks.mega-dread'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a unit only VS Data defines', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  it('is offered, priced and saved', () => {
    const catalogueId = loaded.factions.find((faction) => faction.name === 'Xenos - Orks')!.id
    const detachmentIds = [loaded.detachments.get(catalogueId)!.options[0]!.id]
    const offered = pickerUnitsFor(loaded, rules, catalogueId, '', 2000, [], detachmentIds).find((unit) => unit.id === megaDread)!
    const saved = saveRosterSchema.parse({
      name: '',
      catalogueId,
      detachmentIds,
      disposition: null,
      limit: 2000,
      picks: [{ entryId: offered.id, vs: vsFirstPickOf(loaded, { catalogueId, detachmentIds }, offered.id) }],
      prep: null,
    })
    const price = calculateRosterPrice({ ...saved, units: saved.picks }, loaded, rules)!
    expect(price.units.map((unit) => [unit.name, unit.points])).toEqual([['Mega Dread [Legends]', 225]])
  })
})
