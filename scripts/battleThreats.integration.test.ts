import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { UnitState } from '../src/core/battle'
import type { RosterPick } from '../src/core/roster'
import { armyThreats, survivingUnits } from '../src/client/features/battle/threats'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { datasheetIn } from '../src/shared/catalogue'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import { rosterDatasheetContext } from '../src/shared/rosterDatasheetContext'
import type { LoadedRules } from '../src/shared/rules'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('how far an army’s units reach in battle', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  const unitOf = (entryId: string, at: number, attachedTo?: string): UnitState => ({
    key: `${at}-${entryId}`,
    name: loaded.index.definitions.get(entryId)?.name ?? entryId,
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
      ...(datasheetIn(loaded, list.catalogueId, picks[pickIndex]!.entryId, rosterDatasheetContext(loaded, { ...list, picks, pickIndex }))
        ?.profiles.filter((profile) => profile.type === 'Ranged Weapons')
        .map((profile) => Number.parseInt(profile.values.find((value) => value.name === 'Range')?.value ?? ''))
        .filter((range) => !Number.isNaN(range)) ?? []),
    )

  /** Fire Dragons led by Fuegan, each a VS pick or one the catalogue builds, and the reach Threats gives them. */
  const dragons = (unitVs: boolean, leaderVs: boolean) => {
    const catalogueId = [...loaded.index.datasheets.keys()].find((id) => loaded.index.catalogues.get(id)?.name === 'Xenos - Aeldari')!
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const entryOf = (name: string) =>
      [...loaded.index.datasheets.get(catalogueId)!].find((id) => loaded.index.definitions.get(id)?.name === name)!
    const pick = (name: string, vs: boolean): RosterPick =>
      vs ? { entryId: entryOf(name), vs: vsFirstPickOf(loaded, list, entryOf(name))! } : { entryId: entryOf(name) }
    const picks = [pick('Fire Dragons', unitVs), { ...pick('Fuegan', leaderVs), attachedTo: 0 }]
    const units = [unitOf(picks[0]!.entryId, 0), unitOf(picks[1]!.entryId, 1, `0-${picks[0]!.entryId}`)]
    const { rows, request } = survivingUnits(units, picks)
    return { list, picks, range: armyThreats(rows, rosterCombatants(loaded, rules, { ...list, ...request }))[0]?.range }
  }

  // Main's Threats reads the profile the simulator fields, with no rule applied.
  it('reads a pair the catalogue builds wholly or in part as it always has', () => {
    expect([dragons(false, false).range, dragons(true, false).range, dragons(false, true).range]).toEqual([18, 18, 18])
  })

  // Burning Lance gives the unit's Melta weapons 6" more while Fuegan leads it.
  it('reaches as far as a VS leader’s rule takes the Melta weapons of the VS unit it leads, as their datasheets show', () => {
    const { list, picks, range } = dragons(true, true)
    expect([range, longest(list, picks, 0), longest(list, picks, 1)]).toEqual([24, 18, 24])
  })

  it('reaches as far as the range a Detachment rule gives the weapon its datasheet shows', () => {
    const catalogueId = [...loaded.index.datasheets.keys()].find((id) =>
      (loaded.index.catalogues.get(id)?.name ?? '').endsWith("T'au Empire"),
    )!
    const detachment = loaded.detachments.get(catalogueId)!.options.find((option) => option.name === 'Experimental Prototype Cadre')!
    const list = { catalogueId, detachmentIds: [detachment.id] }
    const entryId = [...loaded.index.datasheets.get(catalogueId)!].find(
      (id) => loaded.index.definitions.get(id)?.name === 'Commander in Coldstar Battlesuit',
    )!
    const picks = [{ entryId, vs: vsFirstPickOf(loaded, list, entryId)! }]
    const { rows, request } = survivingUnits([unitOf(entryId, 0)], picks)
    const [threat] = armyThreats(rows, rosterCombatants(loaded, rules, { ...list, ...request }))
    // The Detachment's Superior Craftsmanship takes the burst cannon's 18" to 24".
    expect([threat?.range, longest(list, picks, 0)]).toEqual([24, 24])
  })
})
