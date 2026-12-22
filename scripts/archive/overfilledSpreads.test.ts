import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildUnit, type RosterPick } from '../../src/core/roster'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { withImportedVsPicks } from '../../src/shared/importedVsPicks'
import { calculateRosterPrice } from '../../src/shared/pricing'
import type { LoadedRules } from '../../src/shared/rules'
import { importVsMaps } from '../../src/server/importVsMaps'
import { loadSnapshot } from '../lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const deathGuard = '5108-f98-63c2-53cb'
const plagueMarines = '7ff5-9b50-8c58-b32e'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a catalogue pick saved fuller than it builds', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = loadSnapshot(directory))
  })

  it('reads through the frozen map as a VS pick of the unit it builds', () => {
    const list = { catalogueId: deathGuard, detachmentIds: [loaded.detachments.get(deathGuard)!.options[0]!.id] }
    // Five Plague Marines: the squad's swaps were filled before a plasma gunner joined, so they hold one more than the
    // four Plague Marines the unit fields, and the build drops the bubotic weapons.
    const picks: RosterPick[] = [
      {
        entryId: plagueMarines,
        models: 5,
        choices: {
          '23ac-4dc8-70e7-1a1/1514-d8d2-e5b6-6edf/528a-5dcd-6f12-c4df': 'b796-6aab-99e7-df31',
          '23ac-4dc8-70e7-1a1/1514-d8d2-e5b6-6edf/e46e-cce5-16ab-2f2b': '8916-89a2-12a-b2c',
        },
        spreads: {
          'edec-cfd6-dde3-43a5/cb44-b5c1-d177-026b': { '0ea3-f888-d4e4-d830': 1 },
          'edec-cfd6-dde3-43a5': {
            '19a8-2c9c-41bd-9a36': 1,
            '342d-b2eb-ffc7-5b5e': 1,
            '6716-dc44-359-f787': 2,
            '96c2-dfc7-57e9-e28a': 0,
          },
        },
      },
    ]
    const price = (units: readonly RosterPick[]) =>
      calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: [...units] }, loaded, rules)
    const [read] = withImportedVsPicks(
      picks,
      list,
      loaded,
      (entryId) => buildUnit(entryId, loaded.index),
      importVsMaps(),
      price(picks)!,
      price,
    )
    expect(read?.vs).toBeDefined()
  })
})
