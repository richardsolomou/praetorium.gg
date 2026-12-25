import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { firstPick, holdsVsData } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const chaosSpaceMarines = 'c8da-e875-58f7-f6d6'
const renegadeWarband = '2cf4-ac9c-5417-10ac'
const chaosLord = 'abb7-f523-2b5a-b634'
const bloodletters = '208b-348-8114-b506'
const daemonicCharioteer = '736e-8d31-9f86-88b3'
const ultramarines = '4029-9237-e8db-af55'
const assaultBrethren = '549e-86b2-b786-c802'
// Ambull, Bastion, Firestorm Redoubt, Fortress of Redemption and Guardian Drone, over 500 points.
const fortifications = ['60d8-7d2-71d-6e4a', '89f2-5111-a9c4-6016', '578b-5072-a0d5-ba2', 'ecf6-b23e-96d9-2d16', 'da3c-7385-5909-abd5']

describe.skipIf(!holdsVsData(directory))('allied units over their points', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  const pointErrors = (list: { catalogueId: string; detachmentIds: string[] }, units: RosterPick[]) =>
    calculateRosterPrice({ ...list, disposition: null, limit: 2000, units }, loaded, rules)!.errors.flatMap((error) =>
      /points/.test(error.message) ? [`${error.entryName}: ${error.message}`] : [],
    )

  it('holds daemons in a Chaos Space Marines army to VS Data’s own points limit', () => {
    const list = { catalogueId: chaosSpaceMarines, detachmentIds: [renegadeWarband] }
    const units = [chaosLord, bloodletters, bloodletters, bloodletters, bloodletters, daemonicCharioteer].map((entryId) =>
      firstPick(loaded, list, entryId),
    )
    expect(pointErrors(list, units)).toEqual([
      expect.stringMatching(/^Army: allied Legiones Daemonica units cost at most 500 points, cost \d+$/),
    ])
  })

  it('holds Unaligned Forces to VS Data’s own points limit', () => {
    const list = { catalogueId: ultramarines, detachmentIds: [assaultBrethren] }
    const units = fortifications.map((entryId) => firstPick(loaded, list, entryId))
    expect(pointErrors(list, units)).toEqual([
      expect.stringMatching(/^Army: allied Unaligned Forces units cost at most 500 points, cost \d+$/),
    ])
  })
})
