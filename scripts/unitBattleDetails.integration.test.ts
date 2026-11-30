import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { unitBattleDetailsIn as catalogueBattleDetailsIn } from '../src/shared/catalogue'
import { unitIdsIn } from '../src/shared/cataloguePicker'
import { unitBattleDetailsIn } from '../src/shared/unitBattleDetails'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

it.skipIf(!fs.existsSync(path.join(directory, 'definitions')))(
  'gives every datasheet the battle details the catalogue gives it, from VS Data where VS Data prints its stat lines',
  () => {
    const { catalogue: loaded } = sharedSnapshot(directory)
    const differing = loaded.factions.flatMap((faction) => {
      const entries = unitIdsIn(loaded, faction.id, { nonMatchedPlay: true })
      const catalogue = new Map(catalogueBattleDetailsIn(loaded, faction.id, entries).map((details) => [details.entryId, details]))
      return unitBattleDetailsIn(loaded, faction.id, entries).flatMap((details) =>
        JSON.stringify(details) === JSON.stringify(catalogue.get(details.entryId)) ? [] : [`${faction.name}: ${details.entryId}`],
      )
    })
    expect(differing).toEqual([])
  },
  120_000,
)
