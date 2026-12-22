import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { vsDataConstructionSchema, vsDataDefinitions, type VsDataDefinitions } from '../../src/core/vsDataConstruction'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../../src/shared/pickerUnits'
import { calculateRosterPrice, savedRosterPriceInput } from '../../src/shared/pricing'
import { loadSnapshot } from '../lib/catalogueSnapshotLoad'
import { legacyIds, vsRosterOf } from '../lib/vsDataRosters'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const spaceMarines = 'e0af-67df-9d63-8fb7'
const devastatorBrethren = '3bb2-fd56-d456-de75'
const ancient = 'cd69-af58-774-d387'
const honourOfVigilance = 'space-marines.devastator-brethren.honour-of-vigilance'
// Null Nodules, which Crusher Stampede's rules version retires, as BSData still files it.
const nullNodules = 'a871-eedb-51f1-d830'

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

  // A list saved with an Enhancement the rules version retires keeps it, to be undone, though no new pick is offered it.
  it('keeps a retired Enhancement a saved list holds, offering it to no new pick', () => {
    const tyranids = [...loaded.index.catalogues.values()].find((book) => book.name === 'Xenos - Tyranids')!.id
    const crusherStampede = loaded.detachments.get(tyranids)!.options.find((option) => option.name === 'Crusher Stampede')!.id
    const tervigon = pickerUnitsFor(loaded, rules, tyranids, '').find((unit) => unit.name === 'Tervigon')!.id
    const list = { catalogueId: tyranids, detachmentIds: [crusherStampede], disposition: null, limit: 2000 }
    const enhancements = (pick: { entryId: string; choices?: Record<string, string> }) =>
      calculateRosterPrice(savedRosterPriceInput({ ...list, picks: [pick] }), loaded, rules)!.units[0]!.choices.filter(
        (choice) => choice.kind === 'enhancement',
      )
    const fresh = enhancements({ entryId: tervigon })
    expect(fresh.flatMap((choice) => choice.options.map((option) => option.id))).not.toContain(nullNodules)
    const held = enhancements({ entryId: tervigon, choices: { [fresh[0]!.key]: nullNodules } })
    expect(held.flatMap((choice) => choice.options.filter((option) => option.count > 0).map((option) => option.id))).toEqual([nullNodules])
  })
})
