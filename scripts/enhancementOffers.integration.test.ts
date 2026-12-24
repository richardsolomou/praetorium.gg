import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsVsData(directory))('the Enhancements a unit is offered', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  it('leaves out one VS Data’s eligibility refuses the unit, as the list check does', () => {
    const catalogueId = bookNamed(loaded, 'Imperium - Adeptus Astartes - Space Marines')
    const gladius = loaded.detachments.get(catalogueId)!.options.find((option) => option.name === 'Gladius Task Force')!.id
    const list = { catalogueId, detachmentIds: [gladius], disposition: null, limit: 600 }
    const librarian = firstPick(loaded, list, unitNamed(loaded, catalogueId, 'Librarian'))
    const [unit] = calculateRosterPrice({ ...list, units: [librarian] }, loaded, rules)!.units
    const offered = unit!.choices.flatMap((choice) => (choice.kind ? choice.options.map((option) => option.name) : []))
    expect(offered.length).toBeGreaterThan(0)
    expect(offered).not.toContain('Standard of the Emperor Ascendant')
  })
})
