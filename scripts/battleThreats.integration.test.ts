import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { UnitState } from '../src/core/battle'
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
    const unit: UnitState = {
      key: `0-${entryId}`,
      name: 'Commander in Coldstar Battlesuit',
      entryId,
      points: 0,
      models: 1,
      alive: 1,
      damage: 0,
      destroyed: false,
      deployed: true,
      formation: 'battlefield',
    }
    const { rows, request } = survivingUnits([unit], picks)
    const [threat] = armyThreats(rows, rosterCombatants(loaded, rules, { ...list, ...request }))
    const shown = datasheetIn(loaded, catalogueId, entryId, rosterDatasheetContext(loaded, { ...list, picks, pickIndex: 0 }))
      ?.profiles.flatMap((profile) => profile.values.flatMap((value) => (value.name === 'Range' ? [Number.parseInt(value.value)] : [])))
      .filter((range) => !Number.isNaN(range))
    // The Detachment's Superior Craftsmanship takes the burst cannon's 18" to 24".
    expect([threat?.range, Math.max(...(shown ?? []))]).toEqual([24, 24])
  })
})
