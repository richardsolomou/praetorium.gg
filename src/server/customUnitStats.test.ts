import { describe, expect, it } from 'vitest'
import { combatMatchup, noExclusions, resolveCombatRequest } from '../core/combatMatchup'
import { combatRuleNotCalculated, combatRuleSelections } from '../core/combatRules'
import type { CustomUnit } from '../core/customUnits'
import type { Datasheet } from '../core/datasheet'
import type { RosterPick } from '../core/roster'
import { rosterSnapshot } from '../core/rosterSnapshot'
import { defaultSnapshot, unitTotal } from '../shared/combatSnapshots'
import { calculateRosterPrice } from '../shared/pricing'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { rosterDatasheet } from '../shared/rosterReads'
import type { VsDataInvulnerableSave } from '../shared/vsData'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { withVsDataSaves } from '../shared/vsDataSaves'
import {
  characterRecord,
  gravisCaptain,
  gravisCaptainPoints,
  gravisCaptainRecords,
  intercessorSquad,
  joinedRecords,
  spaceMarines,
  squadProfileRecords,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'

// A custom unit's changed stat lines and its own abilities, as every reader of its lines and rules sees them, with a
// Lieutenant to lead beside the Captain.
const lieutenant = 'space-marines.lieutenant'
const lieutenantEntry = '9770-3a56-619e-f390'
const loaded = vsOnlyProfiled(
  vsOnlyLoaded(
    joinedRecords(squadProfileRecords, gravisCaptainRecords, {
      definitions: {
        unit: { [lieutenant]: characterRecord('Lieutenant', ['CHARACTER', 'LIEUTENANT']) },
        model: {
          [`${lieutenant}.lieutenant`]: { name: 'Lieutenant', data: { formatVersion: 2, unit: lieutenant, min: 1, max: 1, wargear: {} } },
        },
      },
      factions: [
        {
          id: spaceMarines.faction,
          detachments: [],
          units: [
            gravisCaptainPoints,
            { id: lieutenant, name: 'Lieutenant', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 65 }] }] },
          ],
        },
      ],
    }),
  ),
)
const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] as string[], limit: 2000 }
const squadLine = 'space-marines.intercessor-squad.line'
const boltRifle = 'space-marines.intercessor-squad.bolt-rifle'
const pickOf = (entryId: string, custom?: CustomUnit): RosterPick => ({
  entryId,
  vs: vsFirstPickOf(loaded, list, entryId)!,
  ...(custom ? { custom } : {}),
})
const valueOf = (sheet: Pick<Datasheet, 'profiles'> | null | undefined, profile: string, name: string) =>
  sheet?.profiles.find((each) => each.name === profile)?.values.find((value) => value.name === name)?.value
const fielded = (picks: RosterPick[], pickIndex = 0) => rosterCombatant(loaded, null, { ...list, picks, pickIndex })!
const frozen = (picks: RosterPick[]) => {
  const saved = { ...list, disposition: null, units: picks }
  const priced = calculateRosterPrice(saved, loaded, null)!
  const roster = rosterSnapshot({ id: 'list', name: 'Crusade', ...list, disposition: null, waivedRules: [], picks }, priced, [])
  return roster.built!.units
}

describe('a custom unit’s stat lines', () => {
  const tough: CustomUnit = {
    units: { [squadLine]: { toughness: 5, wounds: 3, invulnerable: 4 } },
    weapons: { [boltRifle]: { strength: 6 } },
  }

  it('reads the same on its card, in the simulator and in a battle', () => {
    const card = rosterDatasheet(
      loaded,
      { ...list, entryId: intercessorSquad.entryId, picks: [pickOf(intercessorSquad.entryId, tough)], pickIndex: 0 },
      false,
      null,
    )
    const simulated = fielded([pickOf(intercessorSquad.entryId, tough)]).selected
    const stats = (sheet: Pick<Datasheet, 'profiles'> | null | undefined) => [
      valueOf(sheet, 'Intercessor Squad', 'T'),
      valueOf(sheet, 'Intercessor Squad', 'W'),
      valueOf(sheet, 'Intercessor Squad', 'InSv'),
      valueOf(sheet, 'Bolt Rifle', 'S'),
    ]
    expect([stats(card), stats(simulated)]).toEqual([
      ['5', '3', '4+', '6'],
      ['5', '3', '4+', '6'],
    ])
    expect(frozen([pickOf(intercessorSquad.entryId, tough)])[0]?.wounds).toBe(3)
    // What its card's saves read beside VS Data's (`shownSaves`).
    expect(card?.customSaves).toEqual([squadLine])
  })

  it('keeps its own invulnerable save over those VS Data prints for its line', () => {
    // VS Data printing a 6+ against ranged attacks and a 4+ against melee ones on the squad's line, as on Wyches'.
    const served: VsDataInvulnerableSave[] = [
      { profile: squadLine, roll: 6, against: 'ranged' },
      { profile: squadLine, roll: 4, against: 'melee' },
    ]
    const saves = (invulnerable?: number | null) => {
      const combatant = fielded([
        pickOf(intercessorSquad.entryId, invulnerable === undefined ? undefined : { units: { [squadLine]: { invulnerable } } }),
      ])
      const units = {
        [combatant.selected.id]: { id: intercessorSquad.entryId, sizes: [], models: [], options: [], invulnerableSaves: served },
      }
      const decorated = withVsDataSaves(combatant, { units, abilities: {}, aliases: {} })
      const typed = decorated.rules.filter((rule) => rule.id.startsWith('vs-data-invulnerable:'))
      return [valueOf(decorated.selected, 'Intercessor Squad', 'InSv'), typed.length]
    }
    expect([saves(), saves(5), saves(null)]).toEqual([
      [undefined, 2],
      ['5+', 0],
      [undefined, 0],
    ])
  })

  it('defends on its changed Wounds in the simulator', () => {
    const total = (custom?: CustomUnit) => unitTotal(defaultSnapshot(fielded([pickOf(intercessorSquad.entryId, custom)])), 'wounds')
    expect(total(tough)).toBe((total()! / 2) * 3)
  })

  it('leaves an identical unit’s Wounds alone', () => {
    const units = frozen([pickOf(intercessorSquad.entryId, tough), pickOf(intercessorSquad.entryId)])
    // The plain one freezes none of its own: its datasheet's printed Wounds decide (`unitBattleDetailsIn`).
    expect(units.map((unit) => unit.wounds)).toEqual([3, undefined])
  })
})

describe('a custom unit’s weapon range and abilities', () => {
  const chainsword = 'space-marines.intercessor-squad.chainsword'
  const shooting = (custom: CustomUnit | undefined, distance?: number) => {
    const attacker = defaultSnapshot(fielded([pickOf(intercessorSquad.entryId, custom)]))
    const defender = defaultSnapshot(fielded([pickOf(intercessorSquad.entryId)]))
    const request = combatMatchup(attacker, defender, { preferences: {}, excluded: noExclusions(), allocation: [] }).request(
      distance === undefined ? {} : { ranged: { distance } },
    )
    return resolveCombatRequest(request).ranged?.result?.meanDamage ?? 0
  }
  const rifle = (stats: NonNullable<CustomUnit['weapons']>[string]): CustomUnit => ({ weapons: { [boltRifle]: stats }, weaponRows: true })

  it('print on its card, and leave a melee weapon its reach', () => {
    const custom: CustomUnit = {
      weapons: { [boltRifle]: { range: 30, keywords: ['Sustained Hits 1', 'Anti-Monster 4+'] }, [chainsword]: { range: 12 } },
    }
    const sheet = rosterDatasheet(
      loaded,
      { ...list, entryId: intercessorSquad.entryId, picks: [pickOf(intercessorSquad.entryId, custom)], pickIndex: 0 },
      true,
      null,
    )
    expect([
      valueOf(sheet, 'Bolt Rifle', 'Range'),
      valueOf(sheet, 'Bolt Rifle', 'Keywords'),
      valueOf(sheet, 'Chainsword', 'Range'),
    ]).toEqual(['30"', 'Sustained Hits 1, Anti-Monster 4+', 'Melee'])
  })

  it('count in the simulator: Sustained Hits adds hits, Anti answers its target alone, and the range decides who shoots', () => {
    const plain = shooting(undefined)
    expect(shooting(rifle({ keywords: ['Sustained Hits 1'] }))).toBeGreaterThan(plain)
    expect(shooting(rifle({ keywords: ['Anti-Infantry 2+'] }))).toBeGreaterThan(plain)
    expect(shooting(rifle({ keywords: ['Anti-Monster 2+'] }))).toBeCloseTo(plain)
    expect(shooting(undefined, 28)).toBe(0)
    expect(shooting(rifle({ range: 30 }), 28)).toBeGreaterThan(0)
  })
})

describe('a custom unit’s own abilities', () => {
  const lethal = (attachedUnit?: boolean): CustomUnit => ({
    abilities: [
      { name: 'Crucible Champion', description: 'Hits hard.', grants: { lethal: true }, ...(attachedUnit ? { attachedUnit } : {}) },
    ],
  })
  // The squad led by its Captain shooting a plain squad, with the Captain's ability its own or the whole unit's.
  const damageOf = (captain?: CustomUnit, squad?: CustomUnit) => {
    const attacker = defaultSnapshot(
      fielded([pickOf(intercessorSquad.entryId, squad), { ...pickOf(gravisCaptain.entryId, captain), attachedTo: 0 }]),
    )
    const defender = defaultSnapshot(fielded([pickOf(intercessorSquad.entryId)]))
    const request = combatMatchup(attacker, defender, { preferences: {}, excluded: noExclusions(), allocation: [] }).request({})
    return resolveCombatRequest(request).ranged!.result!.meanDamage
  }

  it('keeps a grant to its bearer unless it reaches the attached unit', () => {
    const [none, bearer, unit] = [damageOf(), damageOf(lethal()), damageOf(lethal(true))]
    expect([bearer > none, unit > bearer]).toEqual([true, true])
  })

  it('keeps two members’ abilities of one name apart', () => {
    const [captain, squad, both] = [damageOf(lethal()), damageOf(undefined, lethal()), damageOf(lethal(), lethal())]
    expect([both > captain, both > squad]).toEqual([true, true])
  })

  it('lists each member’s ability once, apart from another member’s, wherever the list puts the unit and whoever else leads it', () => {
    const veterans: CustomUnit = { abilities: [{ name: 'Veterans', description: 'Steady.', grants: { lethal: true } }] }
    const customRules = (before: RosterPick[], alsoLeading: RosterPick[] = []) => {
      const at = before.length
      const led = fielded(
        [
          ...before,
          pickOf(intercessorSquad.entryId, veterans),
          ...alsoLeading.map((pick) => ({ ...pick, attachedTo: at })),
          { ...pickOf(gravisCaptain.entryId, lethal(true)), attachedTo: at },
        ],
        at,
      )
      // As the simulator lists the attached unit's rules, each with its own switch (`useCombatant`).
      const { rules } = combatRuleSelections([...led.rules, ...led.companions.flatMap((member) => member.rules)], {})
      const custom = rules.filter((rule) => rule.customAbility).map((rule) => [rule.name, rule.id])
      return custom.toSorted(([left], [right]) => left!.localeCompare(right!))
    }
    const alone = customRules([])
    expect([alone.map(([name]) => name), new Set(alone.map(([, id]) => id)).size]).toEqual([['Crucible Champion', 'Veterans'], 2])
    // The simulator keeps a switch by its rule's ID when the unit is fielded without the rest of its list, and while
    // another leader joins it, leaves it or falls.
    expect([customRules([pickOf(intercessorSquad.entryId)]), customRules([], [pickOf(lieutenantEntry)])]).toEqual([alone, alone])
  })

  it('lists an ability that grants nothing as not calculated', () => {
    const rules = fielded([pickOf(intercessorSquad.entryId, { abilities: [{ name: 'Oath of Moment', description: 'Swears.' }] })]).rules
    const rule = rules.find((each) => each.name === 'Oath of Moment')!
    expect(combatRuleNotCalculated(rule, ['attacker', 'defender'])).toBe(true)
  })
})
