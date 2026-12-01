import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Roster } from '../src/core/battle'
import type { RosterPick } from '../src/core/roster'
import { app } from '../src/server/app'
import { fieldedSealedList } from '../src/server/rosterUsage'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'

vi.mock('../src/server/app', () => ({ app: vi.fn() }))

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const tau = 'd81a-61dd-6d27-a3ce'
const ghostkeel = '9004-87fb-677b-6859'
const fusionCollider = 'tau-empire.ghostkeel-battlesuit.ghostkeel-battlesuit-fusion-collider'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a VS pick whose saved wargear VS Data has retired', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null
  let list: { catalogueId: string; detachmentIds: string[] }
  let held: RosterPick
  let retired: RosterPick
  const price = (pick: RosterPick) => calculateRosterPrice({ ...list, disposition: null, limit: 2000, units: [pick] }, loaded, rules)

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = loadSnapshot(directory))
    list = { catalogueId: tau, detachmentIds: [loaded.detachments.get(tau)!.options[0]!.id] }
    held = { entryId: ghostkeel, vs: vsFirstPickOf(loaded, list, ghostkeel)! }
    retired = {
      entryId: ghostkeel,
      vs: { ...held.vs!, options: { ...held.vs!.options, [fusionCollider]: { 'tau-empire.retired-gun': 1 } } },
    }
  })

  it('asks the player to reselect its options', () => {
    expect(price(retired)?.errors).toContainEqual(
      expect.objectContaining({ entryId: ghostkeel, message: 'a saved choice is no longer available; reselect this unit’s options' }),
    )
  })

  it('keeps the units a sealed list froze', async () => {
    const frozen = price(held)!.units.map((unit) => ({
      entryId: unit.entryId,
      name: unit.name,
      models: unit.size.models,
      modelLines: unit.modelLines,
    }))
    vi.mocked(app).mockReturnValue({
      catalogueFor: async () => loaded,
      rulesFor: async () => rules,
      repository: { abilityRemindersByUser: async () => [] },
    } as never)
    const sealed = {
      name: 'Sealed',
      built: { ...list, disposition: null, limit: 2000, waivedRules: [], picks: [retired], units: frozen },
    } as unknown as Roster
    expect((await fieldedSealedList(sealed, 'player')).built?.units).toEqual(frozen)
  })
})
