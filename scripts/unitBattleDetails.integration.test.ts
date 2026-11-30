import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { unitBattleDetailsIn as catalogueBattleDetailsIn } from '../src/shared/catalogue'
import { unitIdsIn } from '../src/shared/cataloguePicker'
import { unitBattleDetailsIn } from '../src/shared/unitBattleDetails'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

it.skipIf(!fs.existsSync(path.join(directory, 'definitions')))(
  'gives every datasheet the battle details the catalogue gives it, but the three units ruled to take VS Data’s wounds',
  () => {
    const { catalogue: loaded } = sharedSnapshot(directory)
    const differing = loaded.factions.flatMap((faction) => {
      const entries = unitIdsIn(loaded, faction.id, { nonMatchedPlay: true })
      const catalogue = new Map(catalogueBattleDetailsIn(loaded, faction.id, entries).map((details) => [details.entryId, details]))
      return unitBattleDetailsIn(loaded, faction.id, entries).flatMap((details) =>
        JSON.stringify(details) === JSON.stringify(catalogue.get(details.entryId))
          ? []
          : [`${loaded.index.definitions.get(details.entryId)?.name} ${details.wounds}W`],
      )
    })
    // Ruled: each prints one value per model, where the catalogue adds Sir Hekhtur or a storm-shield Terminator.
    expect([...new Set(differing)].toSorted()).toEqual(['Canis Rex 26W', 'Terminator Assault Squad 3W', 'Wolf Guard Terminators 3W'])
  },
  120_000,
)
