import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { unitBattleDetailsIn as catalogueBattleDetailsIn } from '../src/shared/catalogue'
import { unitIdsIn } from '../src/shared/cataloguePicker'
import { unitBattleDetailsIn } from '../src/shared/unitBattleDetails'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

const read = fs.existsSync(path.join(directory, 'definitions')) ? sharedSnapshot(directory).catalogue : null

let paired: { details: ReturnType<typeof unitBattleDetailsIn>[number]; catalogue?: ReturnType<typeof catalogueBattleDetailsIn>[number] }[]
/** Every datasheet's details from both readers, read once. */
const pairs = () =>
  (paired ??= read!.factions.flatMap((faction) => {
    const entries = unitIdsIn(read!, faction.id, { nonMatchedPlay: true })
    const catalogue = new Map(catalogueBattleDetailsIn(read!, faction.id, entries).map((details) => [details.entryId, details]))
    return unitBattleDetailsIn(read!, faction.id, entries).map((details) => ({ details, catalogue: catalogue.get(details.entryId) }))
  }))

it.skipIf(!read)(
  'gives every datasheet the wounds and transport capacity the catalogue gives it, but the three units ruled to take VS Data’s wounds',
  () => {
    const differing = pairs().flatMap(({ details: { transportAbility, ...details }, catalogue }) => {
      // A unit only VS Data defines has no catalogue datasheet to compare: its details are VS Data's alone.
      if (!read!.index.definitions.has(details.entryId)) return []
      const { transportRule: _rule, ...printed } = catalogue ?? { entryId: '' }
      return JSON.stringify(details) === JSON.stringify(transportAbility ? printed : catalogue)
        ? []
        : [`${read!.index.definitions.get(details.entryId)?.name} ${details.wounds}W`]
    })
    // Ruled: each prints one value per model, where the catalogue adds Sir Hekhtur or a storm-shield Terminator. The
    // Deathwatch book's Corvus Blackstar carries its own book's VS Data record's capacity, not the datasheet's (#2801).
    expect([...new Set(differing)].toSorted()).toEqual([
      'Canis Rex 26W',
      'Corvus Blackstar 14W',
      'Terminator Assault Squad 3W',
      'Wolf Guard Terminators 3W',
    ])
  },
  120_000,
)

it.skipIf(!read)(
  'freezes a Chaos Rhino’s Transport ability in place of its printed rule',
  () => {
    const rhino = pairs().find(({ details }) => details.entryId === 'bd1-b506-69be-d983')?.details
    expect(read!.vsRoster?.abilities?.names[rhino?.transportAbility ?? '']?.toLowerCase()).toBe('transport')
  },
  120_000,
)
