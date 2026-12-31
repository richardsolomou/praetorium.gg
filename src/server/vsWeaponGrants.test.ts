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
const [steadyAim, huntingEye, markedShot, bladeDrill, closeOrder] = [
  `${squad}.steady-aim`,
  `${gravisCaptain.unit}.hunting-eye`,
  `${gravisCaptain.unit}.marked-shot`,
  `${squad}.blade-drill`,
  `${squad}.close-order`,
]
const weaponRule = (id: string, name: string, ability: string, to: string, more = {}) => ({
  kind: 'ability',
  id,
  aliases: [],
  name,
  summary: 'A rule.',
  data: { facts: { format: 'vs-data-facts', version: '1', fields: { weaponAbilities: [{ ability, attacks: ['ranged'], to }], ...more } } },
})
/**
 * How the simulator reads Hunting Eye: Lethal Hits for the ranged attacks of the unit its bearer leads. `shown: null`
 * keeps the reading off the sheet, so only the rule's grant can print it there.
 */
const huntingEyeCombat = {
  combat: {
    applies: { leading: true, reachesAttached: true },
    readings: [
      {
        choices: [{ conditions: [], effects: [{ role: 'attacker', attacks: ['ranged'], weaponAbility: 'lethal hits' }] }],
        default: 1,
        shown: null,
      },
    ],
    trees: [[{ reading: 0 }]],
    contexts: { 'leading.one.known': 0, 'leading.many.known': 0 },
  },
}
/** A rule of the squad's own whose combat reading's default choice, which also prints on the sheet, is `effects`. */
const ownCombatRule = (id: string, name: string, effects: object[]) => ({
  kind: 'ability',
  id,
  aliases: [],
  name,
  summary: 'A rule.',
  data: {
    facts: {
      format: 'vs-data-facts',
      version: '1',
      fields: {
        combat: {
          applies: {},
          readings: [{ choices: [{ conditions: [], effects }], default: 1 }],
          trees: [[{ reading: 0 }]],
          contexts: { 'own.one.known': 0, 'own.many.known': 0 },
        },
      },
    },
  },
})
/**
 * How the simulator reads Blade Drill: Lethal Hits for the melee attacks of the squad's Sergeant and Precision for those
 * of its INFANTRY models, which are all of them.
 */
const bladeDrillRule = ownCombatRule(bladeDrill, 'Blade Drill', [
  { role: 'attacker', attacks: ['melee'], weaponAbility: 'lethal hits', modelKeywords: ['INTERCESSOR SERGEANT'] },
  { role: 'attacker', attacks: ['melee'], weaponAbility: 'precision', modelKeywords: ['INFANTRY'] },
])
const captainRecord = gravisCaptainRecords.definitions!.unit![gravisCaptain.unit]!

/**
 * Every model's Bolt Pistol prints PISTOL and ASSAULT as VS Data spells them, its Bolt Rifle and Knives and Fists
 * nothing; the Captain's Hunting Eye gives the ranged weapons of the unit it leads Lethal Hits, with the simulator's
 * reading of it given `combat`, and `ownAbility`, when given, is what the squad's own Steady Aim gives its ranged weapons.
 * `leaderOwnAbility` is what the Captain's Marked Shot gives the ranged weapons of its own unit, and `drilled` gives the
 * squad Blade Drill. `closeOrder`, when given, is what the squad's own Close Order does in combat, and `rifleKeywords`
 * what its Bolt Rifle prints.
 */
function releaseWith({
  ownAbility,
  combat = false,
  leaderOwnAbility,
  drilled = false,
  closeOrderEffects,
  rifleKeywords,
}: {
  ownAbility?: string
  combat?: boolean
  leaderOwnAbility?: string
  drilled?: boolean
  closeOrderEffects?: object[]
  rifleKeywords?: string[]
} = {}): LoadedCatalogue {
  const [pistol, knives, rifle] = [`${squad}.bolt-pistol`, `${squad}.knives-and-fists`, `${squad}.bolt-rifle`]
  const rifleRecord = squadProfileRecords.definitions!['weapon-profile']![rifle]!
  return vsOnlyProfiled(
    vsOnlyLoaded(
      joinedRecords(squadProfileRecords, gravisCaptainRecords, {
        definitions: {
          unit: {
            [squad]: squadRecordWith({
              abilities: [...(ownAbility ? [steadyAim] : []), ...(drilled ? [bladeDrill] : []), ...(closeOrderEffects ? [closeOrder] : [])],
            }),
            [gravisCaptain.unit]: {
              ...captainRecord,
              data: {
                ...captainRecord.data,
                abilities: [huntingEye, ...(leaderOwnAbility ? [markedShot] : [])],
                coreAbilities: [{ ability: 'leader' }],
              },
            },
          },
          'weapon-profile': {
            ...(rifleKeywords ? { [rifle]: { ...rifleRecord, data: { ...rifleRecord.data, keywords: rifleKeywords } } } : {}),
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
            [knives]: record('Knives and Fists', {
              unit: squad,
              wargear: knives,
              range: 'melee',
              attacks: 3,
              skill: 3,
              strength: 4,
              armourPenetration: 0,
              damage: 1,
            }),
          },
        },
        factions: [{ id: spaceMarines.faction, detachments: [], units: [gravisCaptainPoints] }],
        rules: [
          weaponRule(huntingEye, 'Hunting Eye', 'lethal hits', 'led-unit', combat ? huntingEyeCombat : {}),
          ...(ownAbility ? [weaponRule(steadyAim, 'Steady Aim', ownAbility, 'own-unit')] : []),
          ...(leaderOwnAbility ? [weaponRule(markedShot, 'Marked Shot', leaderOwnAbility, 'own-unit')] : []),
          ...(drilled ? [bladeDrillRule] : []),
          ...(closeOrderEffects ? [ownCombatRule(closeOrder, 'Close Order', closeOrderEffects)] : []),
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
/** The squad with its Sergeant's Knives and Fists swapped for a Chainsword, which no other model carries. */
const sergeantWithChainsword = ([squadPick]: RosterPick[]): RosterPick[] => [
  {
    ...squadPick!,
    vs: { ...squadPick!.vs!, options: { [`${squad}.intercessor-sergeant-knives-and-fists`]: { [`${squad}.chainsword`]: 1 } } },
  },
]
/**
 * The `cell` of each named weapon on the builder sheet of the pick at `pickIndex`, null where it has none; the
 * `available` sheet also lists the weapons the pick's options offer.
 */
const cellsOn = (
  cell: string,
  loaded: LoadedCatalogue,
  picks: RosterPick[],
  pickIndex: number,
  weapons: string[],
  which: 'selected' | 'available' = 'selected',
) => {
  const sheet = rosterLoadoutDatasheets(loaded, { ...list, entryId: picks[pickIndex]!.entryId, picks, pickIndex }, null)[which]!
  return weapons.map((weapon) => {
    const line = sheet.profiles.find((profile) => profile.name === weapon)
    return line ? (line.values.find(({ name }) => name === cell) ?? null) : `no ${weapon} line`
  })
}
const keywordsOn = cellsOn.bind(null, 'Keywords')
const squadWeapons = ['Bolt Rifle', 'Bolt Pistol', 'Knives and Fists']
const leadersLethalHits = [
  { name: 'Keywords', value: 'Lethal Hits', baseValue: '', modifiers: ['Hunting Eye'] },
  { name: 'Keywords', value: 'PISTOL, ASSAULT, Lethal Hits', baseValue: 'PISTOL, ASSAULT', modifiers: ['Hunting Eye'] },
  null,
]

describe('a weapon ability a rule gives', () => {
  it('shows on the ranged weapons of a squad its leader leads, the leader’s own included, credited to the leader’s rule', () => {
    const loaded = releaseWith()
    expect(keywordsOn(loaded, picksOf(loaded, true), 0, squadWeapons)).toEqual(leadersLethalHits)
    expect(keywordsOn(loaded, picksOf(loaded, true), 1, ['Master-crafted Boltgun'])).toEqual([leadersLethalHits[0]])
  })

  // The simulator applies such a grant from the rule's reading (#3516), which leaves the builder sheet as it is.
  it('shows the same where the leader’s rule also has a combat reading', () => {
    const loaded = releaseWith({ combat: true })
    expect(keywordsOn(loaded, picksOf(loaded, true), 0, squadWeapons)).toEqual(leadersLethalHits)
  })

  it('shows on neither the squad nor its leader while apart', () => {
    const loaded = releaseWith()
    const captainAlone = [{ ...picksOf(loaded, true)[1]!, attachedTo: undefined }]
    expect([
      keywordsOn(loaded, picksOf(loaded, false), 0, squadWeapons),
      keywordsOn(loaded, captainAlone, 0, ['Master-crafted Boltgun']),
    ]).toEqual([[null, { name: 'Keywords', value: 'PISTOL, ASSAULT' }, null], [null]])
  })

  it('from the unit’s own rule, leaves a weapon that already prints it as printed, in any case', () => {
    const loaded = releaseWith({ ownAbility: 'assault' })
    expect(keywordsOn(loaded, picksOf(loaded, false), 0, squadWeapons)).toEqual([
      { name: 'Keywords', value: 'Assault', baseValue: '', modifiers: ['Steady Aim'] },
      { name: 'Keywords', value: 'PISTOL, ASSAULT' },
      null,
    ])
  })

  it('prints once where the unit’s own rule and its leader’s give the same, credited to both', () => {
    const loaded = releaseWith({ ownAbility: 'lethal hits' })
    expect(keywordsOn(loaded, picksOf(loaded, true), 0, squadWeapons.slice(0, 2))).toEqual([
      { name: 'Keywords', value: 'Lethal Hits', baseValue: '', modifiers: ['Steady Aim', 'Hunting Eye'] },
      { name: 'Keywords', value: 'PISTOL, ASSAULT, Lethal Hits', baseValue: 'PISTOL, ASSAULT', modifiers: ['Steady Aim', 'Hunting Eye'] },
    ])
  })

  it('from the leader’s own rule, shows on the leader’s weapons and not the squad’s, nor the squad’s own on the leader', () => {
    const loaded = releaseWith({ ownAbility: 'heavy', leaderOwnAbility: 'precision' })
    const led = picksOf(loaded, true)
    expect([keywordsOn(loaded, led, 0, squadWeapons.slice(0, 2)), keywordsOn(loaded, led, 1, ['Master-crafted Boltgun'])]).toEqual([
      [
        { name: 'Keywords', value: 'Heavy, Lethal Hits', baseValue: '', modifiers: ['Steady Aim', 'Hunting Eye'] },
        {
          name: 'Keywords',
          value: 'PISTOL, ASSAULT, Heavy, Lethal Hits',
          baseValue: 'PISTOL, ASSAULT',
          modifiers: ['Steady Aim', 'Hunting Eye'],
        },
      ],
      [{ name: 'Keywords', value: 'Precision, Lethal Hits', baseValue: '', modifiers: ['Marked Shot', 'Hunting Eye'] }],
    ])
  })
})

describe('a weapon ability a rule gives only some models', () => {
  const blades = ['Chainsword', 'Knives and Fists']
  const precision = { name: 'Keywords', value: 'Precision', baseValue: '', modifiers: ['Blade Drill'] }

  it('shows on a weapon only the models it reaches carry, and not on one others carry too', () => {
    const loaded = releaseWith({ drilled: true })
    expect([
      keywordsOn(loaded, sergeantWithChainsword(picksOf(loaded, false)), 0, blades),
      keywordsOn(loaded, picksOf(loaded, false), 0, ['Knives and Fists']),
    ]).toEqual([[{ ...precision, value: 'Lethal Hits, Precision' }, precision], [precision]])
  })

  // The squad's one line stands for every model, so a weapon an option offers takes what all of them would.
  it('shows on a weapon an option offers that no model carries yet, where every model would take it', () => {
    const loaded = releaseWith({ drilled: true })
    const [offered] = keywordsOn(loaded, picksOf(loaded, false), 0, ['Chainsword'], 'available')
    expect(offered).toMatchObject({ value: expect.stringContaining('Precision'), modifiers: ['Blade Drill'] })
  })
})

describe('a change a rule makes to some of its unit’s weapons', () => {
  const ranged = (more: object) => ({ role: 'attacker', attacks: ['ranged'], ...more })
  const melee = (more: object) => ({ role: 'attacker', attacks: ['melee'], ...more })
  const closeOrderOn = (keywords: string, more = {}) => ({ name: 'Keywords', value: keywords, modifiers: ['Close Order'], ...more })

  it('lands on the weapon it names, the weapons with an ability of a kind, or those without one, and no others', () => {
    const loaded = releaseWith({
      rifleKeywords: ['RAPID FIRE 1'],
      closeOrderEffects: [
        ranged({ weapon: 'Bolt Rifle', weaponAbility: 'ignores cover' }),
        ranged({ weaponHas: 'rapid fire', weaponAbility: 'lethal hits' }),
        ranged({ weaponLacks: 'rapid fire', weaponAbility: 'heavy' }),
      ],
    })
    expect(keywordsOn(loaded, picksOf(loaded, false), 0, squadWeapons)).toEqual([
      closeOrderOn('RAPID FIRE 1, Ignores Cover, Lethal Hits', { baseValue: 'RAPID FIRE 1' }),
      closeOrderOn('PISTOL, ASSAULT, Heavy', { baseValue: 'PISTOL, ASSAULT' }),
      null,
    ])
  })

  // Of two of a kind, one that gives at least as much however it rolls stands alone.
  it.each([
    [
      'replaces a weaker one the weapon prints',
      'SUSTAINED HITS 1',
      { weaponAbility: 'sustained hits 2' },
      closeOrderOn('Sustained Hits 2', { baseValue: 'SUSTAINED HITS 1' }),
    ],
    [
      'leaves one the weapon prints that gives at least as much, uncredited',
      'SUSTAINED HITS 2',
      { weaponAbility: 'sustained hits 1' },
      { name: 'Keywords', value: 'SUSTAINED HITS 2' },
    ],
    [
      'leaves one the weapon prints that never rolls less, uncredited',
      'SUSTAINED HITS D3',
      { weaponAbility: 'sustained hits 1' },
      { name: 'Keywords', value: 'SUSTAINED HITS D3' },
    ],
    [
      'prints beside one that may roll more or less',
      'SUSTAINED HITS D3',
      { weaponAbility: 'sustained hits 2' },
      closeOrderOn('SUSTAINED HITS D3, Sustained Hits 2', { baseValue: 'SUSTAINED HITS D3' }),
    ],
    [
      'prints beside a weaker one when it holds against some targets only',
      'SUSTAINED HITS 1',
      { weaponAbility: 'sustained hits 2', targetKeywords: ['INFANTRY'] },
      closeOrderOn('SUSTAINED HITS 1, Sustained Hits 2: Infantry', { baseValue: 'SUSTAINED HITS 1' }),
    ],
    [
      'prints beside a stronger one the weapon prints against some targets only',
      'SUSTAINED HITS 2: MONSTER/VEHICLE',
      { weaponAbility: 'sustained hits 1' },
      closeOrderOn('SUSTAINED HITS 2: MONSTER/VEHICLE, Sustained Hits 1', { baseValue: 'SUSTAINED HITS 2: MONSTER/VEHICLE' }),
    ],
  ])('an ability with an amount %s', (_, printed, given, shown) => {
    const loaded = releaseWith({ rifleKeywords: [printed], closeOrderEffects: [ranged(given)] })
    expect(keywordsOn(loaded, picksOf(loaded, false), 0, ['Bolt Rifle'])).toEqual([shown])
  })

  it('prints a changed characteristic credited to the rule, a set value before an added one, and one left alone uncredited', () => {
    const loaded = releaseWith({
      closeOrderEffects: [
        ranged({ characteristic: { name: 'strength', add: 1 } }),
        ranged({ characteristic: { name: 'ballistic-skill', set: 3 } }),
        melee({ characteristic: { name: 'attacks', add: 1 } }),
        melee({ characteristic: { name: 'attacks', set: 6 } }),
      ],
    })
    const picks = picksOf(loaded, false)
    const strength = { name: 'S', value: '5', baseValue: '4', modifiers: ['Close Order'] }
    expect([
      cellsOn('S', loaded, picks, 0, squadWeapons.slice(0, 2)),
      cellsOn('BS', loaded, picks, 0, ['Bolt Rifle']),
      cellsOn('A', loaded, picks, 0, ['Knives and Fists']),
    ]).toEqual([
      [strength, strength],
      [{ name: 'BS', value: '3+' }],
      [{ name: 'A', value: '7', baseValue: '3', modifiers: ['Close Order'] }],
    ])
  })

  it('leaves out a weapon a model it excludes carries', () => {
    const loaded = releaseWith({
      closeOrderEffects: [melee({ weaponAbility: 'precision', excludedModelKeywords: ['INTERCESSOR SERGEANT'] })],
    })
    expect([
      keywordsOn(loaded, sergeantWithChainsword(picksOf(loaded, false)), 0, ['Chainsword', 'Knives and Fists']),
      keywordsOn(loaded, picksOf(loaded, false), 0, ['Knives and Fists']),
    ]).toEqual([[null, closeOrderOn('Precision', { baseValue: '' })], [null]])
  })

  // The squad holds the rule as a whole, so the sheet cannot tell which of its models bears it.
  it('leaves a change only the rule’s bearer takes off every weapon of a squad whose own rule it is', () => {
    const loaded = releaseWith({
      closeOrderEffects: [{ role: 'attacker', attacks: ['ranged', 'melee'], weaponAbility: 'precision', bearerOnly: true }],
    })
    expect(keywordsOn(loaded, picksOf(loaded, false), 0, squadWeapons)).toEqual([
      null,
      { name: 'Keywords', value: 'PISTOL, ASSAULT' },
      null,
    ])
  })
})
