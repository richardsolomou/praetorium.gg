import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const spaceMarines = 'e0af-67df-9d63-8fb7'
const gladiusTaskForce = 'd2dc-693e-b491-b16d'
const chaplain = 'dfb5-f763-308d-e0d9'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a VS pick with no catalogue entry', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = loadSnapshot(directory))
  })

  // A unit only VS Data defines, as a Chaplain whose catalogue entry is taken away.
  const withoutEntry = (entryId: string): LoadedCatalogue => {
    const definitions = new Map(loaded.index.definitions)
    definitions.delete(entryId)
    return { ...loaded, index: { ...loaded.index, definitions } }
  }

  it('is priced by VS Data rather than dropped from the list', () => {
    const list = { catalogueId: spaceMarines, detachmentIds: [gladiusTaskForce] }
    const units = [{ entryId: chaplain, vs: vsFirstPickOf(loaded, list, chaplain) }]
    const price = calculateRosterPrice({ ...list, disposition: null, limit: 2000, units }, withoutEntry(chaplain), rules)!
    expect(price.units.map((unit) => [unit.name, unit.points])).toEqual([['Chaplain', 60]])
  })
})
