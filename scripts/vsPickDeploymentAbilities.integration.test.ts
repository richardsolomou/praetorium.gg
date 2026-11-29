import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const leaguesOfVotann = 'f616-3f08-ee8e-3349'
const hearthfyreArsenal = '768a-d0b6-e9a1-c221'
const ironMaster = '4e9a-b459-0e51-a548'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('deployment abilities of VS picks', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = loadSnapshot(directory))
  })

  const fielded = (catalogueId: string, detachmentId: string, unit: { entryId: string; vs?: unknown }) =>
    calculateRosterPrice(
      { catalogueId, detachmentIds: [detachmentId], disposition: null, limit: 2000, units: [unit] as never },
      loaded,
      rules,
    )!.units[0]!

  it('reads what a VS pick’s Enhancement gives its own unit, as Fârstrydr Node’s Deep Strike', () => {
    const list = { catalogueId: leaguesOfVotann, detachmentIds: [hearthfyreArsenal] }
    const vs = { ...vsFirstPickOf(loaded, list, ironMaster)!, enhancement: 'leagues-of-votann.hearthfyre-arsenal.farstrydr-node' }
    expect(fielded(leaguesOfVotann, hearthfyreArsenal, { entryId: ironMaster, vs }).formationOptions).toEqual(['deep-strike'])
  })
})
