import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const drukhari = '38de-521f-1ce0-44a0'
const kabaliteCartel = 'b033-0c01-012e-fcca'
const archon = 'f96f-85f3-fda6-40d9'
const tau = 'd81a-61dd-6d27-a3ce'
const advancedAcquisitionCadre = '4417-6fdc-a5d9-cdf7'
const pathfinderTeam = 'c62a-bda5-844c-e8c6'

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

  it('reads what a VS pick’s Enhancement gives its own unit, as Webway Awl’s Deep Strike', () => {
    const list = { catalogueId: drukhari, detachmentIds: [kabaliteCartel] }
    const vs = { ...vsFirstPickOf(loaded, list, archon)!, enhancement: 'drukhari.kabalite-cartel.webway-awl' }
    expect(fielded(drukhari, kabaliteCartel, { entryId: archon, vs }).formationOptions).toEqual(['deep-strike'])
  })

  it('reads what a VS pick’s wargear gives its own unit, as a Pathfinder Team’s Recon Drone’s Infiltrators', () => {
    const list = { catalogueId: tau, detachmentIds: [advancedAcquisitionCadre] }
    const first = vsFirstPickOf(loaded, list, pathfinderTeam)!
    const drone = { 'tau-empire.pathfinder-team.pathfinder-shasui-wargear-3': { 'tau-empire.pathfinder-team.recon-drone': 1 } }
    const vs = { ...first, options: { ...first.options, ...drone } }
    expect(fielded(tau, advancedAcquisitionCadre, { entryId: pathfinderTeam, vs }).prebattleRules).toEqual(['infiltrators', 'scouts'])
  })
})
