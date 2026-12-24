import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { firstPick, holdsVsData, pickSheet, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const tau = 'd81a-61dd-6d27-a3ce'

describe.skipIf(!holdsVsData(directory))('a VS pick’s own ability the catalogue prints under an option', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  it('shows on its datasheet as one of the datasheet’s abilities', () => {
    const entryId = unitNamed(loaded, tau, 'Tidewall Shieldline')
    const list = { catalogueId: tau, detachmentIds: [loaded.detachments.get(tau)!.options[0]!.id] }
    const sheet = pickSheet(loaded, rules, { ...list, picks: [firstPick(loaded, list, entryId)], pickIndex: 0 })
    expect(sheet?.abilities.find((ability) => ability.name === 'Tidewall Defence Platform')?.kind).toBe('datasheet')
  })
})
