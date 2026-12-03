import { describe, expect, it } from 'vitest'
import { importRosterFile } from '../shared/rosterFiles'
import { gladiusTaskForce, intercessorSquad, spaceMarines, vsOnlyCatalogue } from './vsOnly.fixtures'

const loaded = vsOnlyCatalogue()

/** A Gladius Task Force list of one Intercessor Squad as the official app exports it. */
const file = `Gladius (85 Points)

Space Marines
Gladius Task Force (3 Detachment Points)
Strike Force (2,000 Points)

BATTLELINE

Intercessor Squad (85 Points)
  • 1x Intercessor Sergeant
     ◦ 1x Bolt Pistol
     ◦ 1x Bolt Rifle
     ◦ 1x Knives and Fists
  • 4x Intercessor
     ◦ 4x Bolt Pistol
     ◦ 4x Bolt Rifle
     ◦ 4x Knives and Fists

Exported with App Version: v2.8.1 (149), Data Version: v995`

describe('a list imported with no BSData definitions', () => {
  it('reads its faction, Detachment and units from VS Data alone', () => {
    const imported = importRosterFile({ file }, loaded)
    expect({
      catalogueId: imported.catalogueId,
      detachmentIds: imported.detachmentIds,
      units: imported.units.map((unit) => ({ entryId: unit.entryId, models: unit.vs?.models })),
      unknown: imported.unknown,
      unplaced: imported.unplaced,
    }).toEqual({
      catalogueId: spaceMarines.catalogueId,
      detachmentIds: [gladiusTaskForce.detachmentId],
      units: [{ entryId: intercessorSquad.entryId, models: { [intercessorSquad.sergeant]: 1, [intercessorSquad.intercessor]: 4 } }],
      unknown: [],
      unplaced: [],
    })
  })
})
