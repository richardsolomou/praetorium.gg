import { describe, expect, it } from 'vitest'
import type { RosterPick } from '../core/roster'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { rosterLoadoutDatasheets } from '../shared/rosterReads'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import {
  gladiusList,
  gravisCaptain,
  gravisCaptainPoints,
  gravisCaptainRecords,
  intercessorSquad,
  joinedRecords,
  spaceMarines,
  squadProfileRecords,
  squadRecordWith,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'
import { record } from '../core/vsRecord.fixtures'

// The weapon abilities a builder sheet prints for an Intercessor Squad whose own rule, or whose Captain's, gives its
// weapons one. The rule names are invented.
const squad = intercessorSquad.unit
const [steadyAim, huntingEye] = [`${squad}.steady-aim`, `${gravisCaptain.unit}.hunting-eye`]
const weaponRule = (id: string, name: string, ability: string, to: string) => ({
  kind: 'ability',
  id,
  aliases: [],
  name,
  summary: 'A rule.',
  data: { facts: { format: 'vs-data-facts', version: '1', fields: { weaponAbilities: [{ ability, attacks: ['ranged'], to }] } } },
})
const captainRecord = gravisCaptainRecords.definitions!.unit![gravisCaptain.unit]!

/**
 * The squad's Bolt Pistol prints PISTOL and ASSAULT as VS Data spells them, its Bolt Rifle and Chainsword nothing; the
 * Captain's Hunting Eye gives the ranged weapons of the unit it leads Lethal Hits, and `ownAbility`, when given, is what
 * the squad's own Steady Aim gives its ranged weapons.
 */
function releaseWith(ownAbility?: string): LoadedCatalogue {
  const pistol = `${squad}.bolt-pistol`
  return vsOnlyProfiled(
    vsOnlyLoaded(
      joinedRecords(squadProfileRecords, gravisCaptainRecords, {
        definitions: {
          unit: {
            [squad]: squadRecordWith({ abilities: ownAbility ? [steadyAim] : [] }),
            [gravisCaptain.unit]: {
              ...captainRecord,
              data: { ...captainRecord.data, abilities: [huntingEye], coreAbilities: [{ ability: 'leader' }] },
            },
          },
          'weapon-profile': {
            [pistol]: record('Bolt Pistol', {
              unit: squad,
              wargear: pistol,
              range: 12,
              attacks: 1,
              skill: 3,
              strength: 4,
              armourPenetration: 0,
              damage: 1,
              keywords: ['PISTOL', 'ASSAULT'],
            }),
          },
        },
        factions: [{ id: spaceMarines.faction, detachments: [], units: [gravisCaptainPoints] }],
        rules: [
          weaponRule(huntingEye, 'Hunting Eye', 'lethal hits', 'led-unit'),
          ...(ownAbility ? [weaponRule(steadyAim, 'Steady Aim', ownAbility, 'own-unit')] : []),
        ],
      }),
    ),
  )
}

const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds] }
/** The squad alone, or with the Captain leading it. */
const picksOf = (loaded: LoadedCatalogue, led: boolean): RosterPick[] => {
  const pickOf = (entryId: string): RosterPick => ({ entryId, vs: vsFirstPickOf(loaded, list, entryId)! })
  return [pickOf(intercessorSquad.entryId), ...(led ? [{ ...pickOf(gravisCaptain.entryId), attachedTo: 0 }] : [])]
}
/** The Keywords cell of each named weapon on the builder sheet of the pick at `pickIndex`. */
const keywordsOn = (loaded: LoadedCatalogue, picks: RosterPick[], pickIndex: number, weapons: string[]) => {
  const sheet = rosterLoadoutDatasheets(loaded, { ...list, entryId: picks[pickIndex]!.entryId, picks, pickIndex }, null).selected!
  return weapons.map((weapon) => sheet.profiles.find((profile) => profile.name === weapon)?.values.find(({ name }) => name === 'Keywords'))
}
const squadWeapons = ['Bolt Rifle', 'Bolt Pistol', 'Chainsword']

describe('a weapon ability a rule gives', () => {
  it('shows on the ranged weapons of a squad its leader leads, the leader’s own included, credited to the leader’s rule', () => {
    const loaded = releaseWith()
    expect(keywordsOn(loaded, picksOf(loaded, true), 0, squadWeapons)).toEqual([
      { name: 'Keywords', value: 'Lethal Hits', baseValue: '', modifiers: ['Hunting Eye'] },
      { name: 'Keywords', value: 'PISTOL, ASSAULT, Lethal Hits', baseValue: 'PISTOL, ASSAULT', modifiers: ['Hunting Eye'] },
      undefined,
    ])
    expect(keywordsOn(loaded, picksOf(loaded, true), 1, ['Master-crafted Boltgun'])).toEqual([
      { name: 'Keywords', value: 'Lethal Hits', baseValue: '', modifiers: ['Hunting Eye'] },
    ])
  })

  it('shows on neither the squad nor its leader while apart', () => {
    const loaded = releaseWith()
    const captainAlone = [{ ...picksOf(loaded, true)[1]!, attachedTo: undefined }]
    expect([
      keywordsOn(loaded, picksOf(loaded, false), 0, squadWeapons),
      keywordsOn(loaded, captainAlone, 0, ['Master-crafted Boltgun']),
    ]).toEqual([[undefined, { name: 'Keywords', value: 'PISTOL, ASSAULT' }, undefined], [undefined]])
  })

  it('from the unit’s own rule, leaves a weapon that already prints it as printed, in any case', () => {
    const loaded = releaseWith('assault')
    expect(keywordsOn(loaded, picksOf(loaded, false), 0, squadWeapons)).toEqual([
      { name: 'Keywords', value: 'Assault', baseValue: '', modifiers: ['Steady Aim'] },
      { name: 'Keywords', value: 'PISTOL, ASSAULT' },
      undefined,
    ])
  })

  it('prints once where the unit’s own rule and its leader’s give the same, credited to both', () => {
    const loaded = releaseWith('lethal hits')
    expect(keywordsOn(loaded, picksOf(loaded, true), 0, squadWeapons.slice(0, 2))).toEqual([
      { name: 'Keywords', value: 'Lethal Hits', baseValue: '', modifiers: ['Steady Aim', 'Hunting Eye'] },
      { name: 'Keywords', value: 'PISTOL, ASSAULT, Lethal Hits', baseValue: 'PISTOL, ASSAULT', modifiers: ['Steady Aim', 'Hunting Eye'] },
    ])
  })
})
