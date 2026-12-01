import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice, unavailablePriceSelections } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const tau = 'd81a-61dd-6d27-a3ce'
const ghostkeel = '9004-87fb-677b-6859'
const fusionCollider = 'tau-empire.ghostkeel-battlesuit.ghostkeel-battlesuit-fusion-collider'
const reselect = 'a saved choice is no longer available; reselect this unit’s options'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a VS pick whose saved wargear VS Data has retired', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  let list: { catalogueId: string; detachmentIds: string[] }
  let held: RosterPick
  let retired: RosterPick
  const errors = (pick: RosterPick, on = loaded) =>
    calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: [pick] }, on, rules)?.errors.map((error) => error.message)

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = loadSnapshot(directory))
    list = { catalogueId: tau, detachmentIds: [loaded.detachments.get(tau)!.options[0]!.id] }
    held = { entryId: ghostkeel, vs: vsFirstPickOf(loaded, list, ghostkeel)! }
    retired = {
      entryId: ghostkeel,
      vs: { ...held.vs!, options: { ...held.vs!.options, [fusionCollider]: { 'tau-empire.retired-gun': 1 } } },
    }
  })

  it('asks the player to reselect its options', () => expect(errors(retired)).toContain(reselect))

  it('counts it among the selections an export leaves out', () =>
    expect(
      unavailablePriceSelections({ ...list, disposition: null, limit: 2000, units: [retired] }, loaded).map((problem) => problem.kind),
    ).toContain('vs'))

  it('leaves a pick VS Data still reads alone', () => expect(errors(held)).not.toContain(reselect))

  // A device's main thread holds only the list's own rules version, so the server's reading of another must match it.
  it('leaves one saved in another rules version to that version, on a host that cannot read it', () =>
    expect(errors({ ...retired, rulesVersion: 'legacy-rosters' }, { ...loaded, vsRosterIn: undefined })).not.toContain(reselect))
})
