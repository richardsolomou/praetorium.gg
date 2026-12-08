import fs from 'node:fs'
import { expect, it } from 'vitest'
import { currentPick, currentDetachmentId } from '../src/core/retiredCatalogueIds'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { buildUnit } from '../src/core/roster'
import { unavailableRosterSelections } from '../src/core/rosterSelections'
import type { RosterPick } from '../src/core/roster'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
const catalogue = () => sharedSnapshot(directory).catalogue
const picks: RosterPick[] = [
  { entryId: '3c0a-10a9-8f84-26a3', choices: { 'd0cd-b8dc-82e-5eb8/34be-35f8-9966-c99f/fe9c-f9ed-2182-bd33': '3372-7d35-b60e-24a9' } },
  {
    entryId: 'e1ac-1406-1081-8ea3',
    choices: {
      'b342-4005-baec-3598/6545-a196-d075-bf4e': 'd208-29d5-5f5f-917d',
      'd445-3ac1-64d5-fd4a/3771-6c3c-4035-70fa': 'd865-b3ae-72eb-73e3',
      'f227-6107-836d-3fee/ef39-2ca8-0396-efc9/3b1a-9e16-a44b-b70a': 'ef7c-6497-d952-88a9',
    },
  },
  { entryId: '8b71-580f-ad19-83d7', choices: { '692c-f7be-75d4-ba2d/f1f6-718e-222f-9ed5': 'b440-75d0-9e95-486a' } },
]

it.skipIf(!fs.existsSync(directory))(
  'builds every migrated loadout against the pinned source, where the old paths fail',
  { timeout: 60_000 },
  () => {
    const loaded = catalogue()
    const unavailable = (pick: RosterPick) => {
      const unit = buildUnit(pick.entryId, loaded.index, pick.models, pick.choices)
      return unavailableRosterSelections([pick], unit ? [{ ...unit, key: 0 }] : [])
    }
    expect(picks.map((pick) => [unavailable(pick).length, unavailable(currentPick(pick)).length])).toEqual([
      [1, 0],
      [3, 0],
      [1, 0],
    ])
  },
)

// Run alone, each test loads the catalogue cold, so each takes the first test's budget.
it.skipIf(!fs.existsSync(directory))(
  'equips migrated optional Land Raider weapons instead of silently restoring defaults',
  { timeout: 60_000 },
  () => {
    const loaded = catalogue()
    const pick = currentPick({
      entryId: '2b9d-9c13-9277-d157',
      spreads: { '785c-4575-4fc1-fe2a': { 'fda7-4dfc-d586-8c51': 1, 'aa40-6725-eb70-f48f': 1, '478f-f6a0-3bd4-0853': 1 } },
    })
    const built = buildUnit(pick.entryId, loaded.index, pick.models, pick.choices, { spreads: pick.spreads })!
    expect(
      built.choices.find((choice) => choice.key === '376d-e493-b439-19f4')?.options.map((option) => [option.name, option.count]),
    ).toEqual([
      ['Hunter-killer missile', 1],
      ['Multi-melta', 1],
      ['Storm bolter', 1],
    ])
  },
)

it.skipIf(!fs.existsSync(directory))('resolves each migrated detachment wrapper to its current faction option', { timeout: 60_000 }, () => {
  const loaded = catalogue()
  const mappings = [
    ['4029-9237-e8db-af55', 'profile-detachment-option-a603-5039-f08d-e841-79a8-da59-2007-87b0', 'Gauntlet Task Force'],
    ['470a-6daa-9014-12df', 'profile-detachment-option-470a-6daa-9014-12df-1074-ee64-b992-ce44', 'Ironstorm Spearhead'],
    ['470a-6daa-9014-12df', 'profile-detachment-option-470a-6daa-9014-12df-fb20-be3c-55aa-0512', 'Stormlance Task Force'],
    ['470a-6daa-9014-12df', 'profile-detachment-option-470a-6daa-9014-12df-f261-3980-2765-e3be', 'Assault Brethren'],
    ['470a-6daa-9014-12df', 'profile-detachment-option-470a-6daa-9014-12df-d4d1-aae4-327e-1a9f', 'Tacticus Attack Force'],
    ['470a-6daa-9014-12df', 'profile-detachment-option-470a-6daa-9014-12df-ceec-b79b-0b83-92b6', 'Ironclad Champions'],
    ['94bb-3284-ee14-57a1', 'profile-detachment-option-94bb-3284-ee14-57a1-aa9e-3e30-26a9-2302', 'Terminator Storm Force'],
    ['94bb-3284-ee14-57a1', 'profile-detachment-option-94bb-3284-ee14-57a1-0fa7-f692-c564-45b9', 'Gravis Siege Force'],
    ['94bb-3284-ee14-57a1', 'profile-detachment-option-94bb-3284-ee14-57a1-f261-3980-2765-e3be', 'Assault Brethren'],
  ]
  expect(
    mappings.map(
      ([catalogueId, detachmentId]) =>
        loaded.detachments.get(catalogueId!)?.options.find((option) => option.id === currentDetachmentId(detachmentId!))?.name,
    ),
  ).toEqual(mappings.map(([, , name]) => name))
})
