import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { offeredDetachments } from '../src/shared/vsDataOffers'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsVsData(directory))('a Titan army, which takes no Detachment', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })
  const priced = (book: string, datasheet: string) => {
    const list = { catalogueId: bookNamed(loaded, book), detachmentIds: [] }
    const unit = firstPick(loaded, list, unitNamed(loaded, list.catalogueId, datasheet))
    return calculateRosterPrice({ ...list, disposition: 'take-and-hold', limit: 2_000, units: [unit] }, loaded, rules)!
  }

  it('offers no Detachment, not even an allied one', () => {
    const catalogueId = bookNamed(loaded, 'Imperium - Adeptus Titanicus')
    expect(offeredDetachments(loaded, catalogueId)).toEqual([])
  })

  it('plays Take and Hold', () => {
    expect(priced('Imperium - Adeptus Titanicus', 'Warhound Titan').disposition).toBe('take-and-hold')
  })

  it('fields a Warhound in a Titanicus Traitoris army', () => {
    expect(priced('Chaos - Titanicus Traitoris', 'Chaos Warhound Titan').errors.map((error) => error.message)).not.toContain(
      'cannot be taken by this army',
    )
  })
})
