import fs from 'node:fs'
import { expect, it } from 'vitest'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { calculateRosterPrice } from '../src/shared/pricing'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const darkAngels = 'legacy-profiles~470a-6daa-9014-12df'
const landRaider = '8c40-7f05-28ff-5e1a'

it.skipIf(!fs.existsSync(directory))(
  "adds a unit to a list on an earlier rules version as a VS pick by that version's release, at the catalogue's price",
  () => {
    const loaded = catalogueEditionLoaders(
      directory,
      () => null,
      () => null,
    ).catalogueFor(darkAngels)!
    const list = { catalogueId: darkAngels, detachmentIds: [], disposition: null, limit: 2000 }
    const vs = vsFirstPickOf(loaded, list, landRaider)
    const points = (pick: { entryId: string; vs?: typeof vs }) => calculateRosterPrice({ ...list, units: [pick] }, loaded, null)?.points
    expect({ vs: Boolean(vs), points: points({ entryId: landRaider, vs }) }).toEqual({ vs: true, points: points({ entryId: landRaider }) })
  },
  60_000,
)
