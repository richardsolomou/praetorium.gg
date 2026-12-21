import { describe, expect, it } from 'vitest'
import { rosterDatasheetContext } from '../shared/rosterDatasheetContext'
import { rosterDatasheet, rosterLoadoutDatasheets, savedPickRead } from '../shared/rosterReads'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { intercessorSquad, spaceMarines, vsOnlyCatalogue } from './vsOnly.fixtures'

describe('the builder’s sheets of a unit no catalogue tree prints', () => {
  const loaded = vsOnlyCatalogue()
  const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] }
  const { entryId } = intercessorSquad

  // The loadout shows the unit's keywords and its full-datasheet link only for a sheet with a page to open.
  it('links the loadout of a pick to its reference page', () => {
    const picks = [{ entryId, vs: vsFirstPickOf(loaded, list, entryId)! }]
    expect(rosterLoadoutDatasheets(loaded, savedPickRead({ ...list, picks }, 0)!, null).selected).toMatchObject({
      slug: 'intercessor-squad',
      referenceRoute: { catalogueId: 'space-marines', slug: 'intercessor-squad' },
    })
  })

  it('reads a picker preview, which holds no VS pick, as the pick the builder adds', () => {
    // The picker's datasheet panel asks with no pick of the list in place.
    const data = { ...list, entryId, picks: [], pickIndex: null }
    expect(rosterDatasheet(loaded, data, () => rosterDatasheetContext(loaded, data), false, null)).toMatchObject({
      name: 'Intercessor Squad',
    })
  })
})
