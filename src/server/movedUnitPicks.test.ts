import { describe, expect, it } from 'vitest'
import type { RosterPick } from '../core/roster'
import { movedUnitVs } from './movedUnitPicks'
import { servedLoadout, servedRoster, storedWithTranslations } from './savedPicks'
import { rosterRow } from './rosterPersistence'
import { saveRosterSchema } from '../contracts/schemas'
import { spaceMarines } from './vsOnly.fixtures'

const entryId = 'de04-7058-de9d-d8b8'
const legends = 'imperial-agents.damned-legionnaires-legends'
const sisters = 'b39e-4401-8f3e-fdf7'
const sergeantWeapon = '79cc-dfc7-8b18-da12/47d-28d5-d5d0-8b60'
const squad = '971e-e52f-255e-4cb'
const special = '2149-1376-5cea-acbd'
const specialWeapon = `${squad}/${special}/73ef-2ceb-76e3-aca3`
const heavy = '2d15-f4e1-3d0f-d226'
const flamer = 'cfa1-e18a-98f3-40e8'
const old = (pick: Partial<RosterPick> = {}): RosterPick => ({ entryId, ...pick })
const optionsOf = (pick: RosterPick, book = sisters) => movedUnitVs(book, pick)?.options
const swap = (option: string, wargear: string) => ({ [`${legends}.${option}`]: { [`${legends}.${wargear}`]: 1 } })

describe('Damned Legionnaires saved before the builder used VS Data', () => {
  it('read as the returned Legends unit with their size and every weapon', () => {
    const pick = old({
      models: 7,
      choices: { [sergeantWeapon]: 'b10e-bba6-649b-bcc', [specialWeapon]: flamer },
      spreads: { [squad]: { [special]: 1, [heavy]: 1 } },
    })
    expect(movedUnitVs(sisters, pick)).toEqual({
      models: { [`${legends}.legionnaire-sergeant`]: 1, [`${legends}.legionnaires`]: 6 },
      options: {
        ...swap('legionnaire-sergeant-boltgun', 'plasma-pistol-and-power-weapon'),
        ...swap('legionnaires-boltgun-2', 'flamer'),
        ...swap('legionnaires-boltgun', 'multi-melta'),
      },
    })
  })

  it('carry a chosen weapon the squad did not count, and none its model was put back from', () => {
    expect(optionsOf(old({ choices: { [specialWeapon]: flamer } }))).toEqual(swap('legionnaires-boltgun-2', 'flamer'))
    expect(optionsOf(old({ choices: { [specialWeapon]: flamer }, spreads: { [squad]: { [special]: 0 } } }))).toEqual({})
  })

  it.each([
    ['a choice the maps do not hold', old({ choices: { 'other/choice': 'other-option' } })],
    ['a toggle', old({ toggles: { crusade: 1 } })],
    ['a size the unit cannot field', old({ models: 11 })],
    ['two of a weapon one model carries', old({ spreads: { [squad]: { [special]: 2 } } })],
  ])('stay for the player to reselect with %s', (_, pick) => {
    expect(movedUnitVs(sisters, pick)).toBeUndefined()
  })

  it('stay as they are in a Space Marines list, wherever the pick is filed', () => {
    expect(movedUnitVs(spaceMarines.catalogueId, old())).toBeUndefined()
    expect(movedUnitVs(spaceMarines.catalogueId, old({ catalogueId: 'b00-cd86-4b4c-97ba' }))).toBeUndefined()
  })

  const roster = { catalogueId: sisters, detachmentIds: [], picks: [old({ nickname: 'The Lost' })], updatedAt: Date.parse('2027-01-01') }

  it('are served beside the pick as it is stored, whenever the list was last saved', () => {
    const [pick] = servedRoster(roster).picks
    expect(pick).toEqual({ ...roster.picks[0], translatedVs: movedUnitVs(sisters, old()) })
    const loadout = { catalogueId: sisters, pick: old(), createdAt: roster.updatedAt }
    expect(servedLoadout(loadout).pick.translatedVs).toEqual(movedUnitVs(sisters, old()))
  })

  it('are never written to a list a write only touches', async () => {
    const saved = saveRosterSchema.parse({ name: '', ...roster, disposition: null, limit: 2000, prep: null, printedDefaults: true })
    const row = { ...rosterRow(saved), id: 'roster', userId: 'player', updatedAt: Date.parse('2026-11-01') }
    expect(await storedWithTranslations(row as unknown as Parameters<typeof storedWithTranslations>[0], 0)).toBeNull()
  })
})
