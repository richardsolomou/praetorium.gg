import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const blackTemplars = '36d3-36bc-68dd-40ac'
const assaultBrethren = '549e-86b2-b786-c802'
const emperorsChampion = 'ce18-4cb9-c844-c869'
const ultramarines = '4029-9237-e8db-af55'
const marneusCalgar = '984d-c25b-86dd-9970'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the Emperor’s Champion fielded by VS Data', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = loadSnapshot(directory))
  })

  it('is taken once, by VS Data’s limit on his name keyword', () => {
    const list = { catalogueId: blackTemplars, detachmentIds: [assaultBrethren] }
    const pick = { entryId: emperorsChampion, vs: vsFirstPickOf(loaded, list, emperorsChampion) }
    const { errors } = calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: [pick, pick] }, loaded, rules)!
    expect(errors.flatMap((error) => (error.entryName === "Emperor's Champion" ? [error.message] : []))).toEqual([
      'a roster holds at most 1 EMPEROR’S CHAMPION units',
    ])
  })
})

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('Marneus Calgar fielded by VS Data', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = loadSnapshot(directory))
  })

  it('is held by VS Data’s limit on his name keyword alone', () => {
    const list = { catalogueId: ultramarines, detachmentIds: [assaultBrethren] }
    const pick = { entryId: marneusCalgar, vs: vsFirstPickOf(loaded, list, marneusCalgar) }
    const { errors } = calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: [pick, pick] }, loaded, rules)!
    expect(errors.flatMap((error) => (error.entryName === 'Marneus Calgar' ? [error.message] : []))).toEqual([
      'is limited to 1 per roster',
      'a roster holds at most 1 MARNEUS CALGAR units',
    ])
  })
})
