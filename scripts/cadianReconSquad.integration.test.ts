import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const lasgun = 'astra-militarum.cadian-recon-squad.recon-trooper-lasgun'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a Cadian Recon Squad added to a list', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  it('refuses a weapons team alongside a long-las', () => {
    const catalogueId = loaded.factions.find((faction) => faction.name === 'Imperium - Astra Militarum')!.id
    const detachmentIds = [loaded.detachments.get(catalogueId)!.options[0]!.id]
    const list = { catalogueId, detachmentIds, disposition: null, limit: 2000 }
    const recon = pickerUnitsFor(loaded, rules, catalogueId, '', 2000, [], detachmentIds).find(
      (unit) => unit.name === 'Cadian Recon Squad',
    )!
    const first = vsFirstPickOf(loaded, list, recon.id)
    expect(first, 'a new Cadian Recon Squad starts as a VS Data pick').toBeDefined()
    const weaponsTeam = {
      'astra-militarum.cadian-recon-squad.laspistol-and-missile-launcher': 1,
      'astra-militarum.cadian-recon-squad.laspistol': 1,
      'astra-militarum.cadian-recon-squad.long-las': 1,
    }
    const vs = { ...first!, options: { ...first!.options, [lasgun]: weaponsTeam } }
    const errors = calculateRosterPrice({ ...list, units: [{ entryId: recon.id, vs }] }, loaded, rules)!.errors
    expect(errors.map((error) => `${error.entryName}: ${error.message}`)).toContainEqual(
      expect.stringMatching(/^Cadian Recon Squad: takes at most 2 .*, has 3$/),
    )
  })
})
