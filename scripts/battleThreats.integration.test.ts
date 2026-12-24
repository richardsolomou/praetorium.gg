import { beforeAll, describe, expect, it } from 'vitest'
import type { UnitState } from '../src/core/battle'
import type { RosterPick } from '../src/core/roster'
import { armyThreats, survivingUnits } from '../src/client/features/battle/threats'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, holdsVsData, pickSheet, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsVsData(directory))('how far an army’s units reach in battle', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  const unitOf = (entryId: string, at: number, attachedTo?: string): UnitState => ({
    key: `${at}-${entryId}`,
    name: entryId,
    entryId,
    points: 0,
    models: 1,
    alive: 1,
    damage: 0,
    destroyed: false,
    deployed: true,
    formation: 'battlefield',
    ...(attachedTo ? { attachedTo } : {}),
  })
  /** The longest range each pick's datasheet shows. */
  const longest = (list: { catalogueId: string; detachmentIds: string[] }, picks: RosterPick[], pickIndex: number) =>
    Math.max(
      ...(pickSheet(loaded, rules, { ...list, picks, pickIndex })
        ?.profiles.filter((profile) => profile.type === 'Ranged Weapons')
        .map((profile) => Number.parseInt(profile.values.find((value) => value.name === 'Range')?.value ?? ''))
        .filter((range) => !Number.isNaN(range)) ?? []),
    )

  /** Fire Dragons led by Fuegan, as VS Data first fields each, and the reach Threats gives them. */
  const dragons = () => {
    const catalogueId = bookNamed(loaded, 'Xenos - Aeldari')
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const pick = (name: string): RosterPick => {
      const entryId = unitNamed(loaded, catalogueId, name)
      return { entryId, vs: vsFirstPickOf(loaded, list, entryId)! }
    }
    const picks = [pick('Fire Dragons'), { ...pick('Fuegan'), attachedTo: 0 }]
    const units = [unitOf(picks[0]!.entryId, 0), unitOf(picks[1]!.entryId, 1, `0-${picks[0]!.entryId}`)]
    const { rows, requests } = survivingUnits(units, picks)
    return { list, picks, range: armyThreats(rows, rosterCombatants(loaded, rules, { ...list, ...requests[0]! }))[0]?.range }
  }

  // Burning Lance gives the unit's Melta weapons 6" more while Fuegan leads it.
  it('reaches as far as a VS leader’s rule takes the Melta weapons of the VS unit it leads, as their datasheets show', () => {
    const { list, picks, range } = dragons()
    expect([range, longest(list, picks, 0), longest(list, picks, 1)]).toEqual([24, 18, 24])
  })

  it('reaches as far as the range a Detachment rule gives the weapon its datasheet shows', () => {
    const catalogueId = bookNamed(loaded, "Xenos - T'au Empire")
    const detachment = loaded.detachments.get(catalogueId)!.options.find((option) => option.name === 'Experimental Prototype Cadre')!
    const list = { catalogueId, detachmentIds: [detachment.id] }
    const entryId = unitNamed(loaded, catalogueId, 'Commander in Coldstar Battlesuit')
    const picks = [{ entryId, vs: vsFirstPickOf(loaded, list, entryId)! }]
    const { rows, requests } = survivingUnits([unitOf(entryId, 0)], picks)
    const [threat] = armyThreats(rows, rosterCombatants(loaded, rules, { ...list, ...requests[0]! }))
    // The Detachment's Superior Craftsmanship takes the burst cannon's 18" to 24".
    expect([threat?.range, longest(list, picks, 0)]).toEqual([24, 24])
  })
})
