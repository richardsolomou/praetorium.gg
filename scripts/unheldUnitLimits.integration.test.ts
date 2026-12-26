import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsVsData } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const blackTemplars = '36d3-36bc-68dd-40ac'
const assaultBrethren = '549e-86b2-b786-c802'
const emperorsChampion = 'ce18-4cb9-c844-c869'
const ultramarines = '4029-9237-e8db-af55'
const marneusCalgar = '984d-c25b-86dd-9970'

describe.skipIf(!holdsVsData(directory))('a character VS Data limits by his name keyword', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  it.each([
    ["Emperor's Champion", blackTemplars, emperorsChampion, ['a roster holds at most 1 EMPEROR’S CHAMPION units']],
    ['Marneus Calgar', ultramarines, marneusCalgar, ['is limited to 1 per roster', 'a roster holds at most 1 MARNEUS CALGAR units']],
  ])('is taken once, as %s', (name, catalogueId, entryId, refusals) => {
    const list = { catalogueId, detachmentIds: [assaultBrethren] }
    const pick = { entryId, vs: vsFirstPickOf(loaded, list, entryId) }
    const { errors } = calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: [pick, pick] }, loaded, rules)!
    expect(errors.flatMap((error) => (error.entryName === name ? [error.message] : []))).toEqual(refusals)
  })
})
