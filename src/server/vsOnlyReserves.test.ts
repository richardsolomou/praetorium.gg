import { describe, expect, it } from 'vitest'
import { startRows, startedList } from '../client/features/rosters/builder/startModel'
import type { RosterPick, VsPick } from '../core/roster'
import { frozenUnits } from '../core/rosterSnapshot'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { calculateRosterPrice } from '../shared/pricing'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import {
  characterRecord,
  gladiusList,
  gladiusTaskForce,
  gravisCaptain,
  gravisCaptainPoints,
  intercessorSquad,
  spaceMarines,
  vsOnlyCatalogue,
  vsOnlyLoaded,
  type VsOnlyRecords,
} from './vsOnly.fixtures'
import { record } from '../core/vsRecord.fixtures'

// What a list's Reserves step reads from its price: the units a rule lets a player pick for a deployment ability as the battle
// begins, and the units whose points stay out of the Strategic Reserves limit. The rule names are invented.
const { unit: captain, entryId: captainEntry } = gravisCaptain
const id = (name: string) => `${gladiusTaskForce.id}.${name}`
const [dropAssault, flankGuard, beacon, cloak] = [id('drop-assault'), id('flank-guard'), id('homing-beacon'), id('shroud-cloak')]

const rule = (ruleId: string, name: string, fields: Record<string, unknown>) => ({
  kind: 'ability',
  id: ruleId,
  aliases: [],
  name,
  summary: 'A rule.',
  data: { facts: { format: 'vs-data-facts', version: '1', fields } },
})
const pickedGrant = (ability: string, picked: Record<string, unknown>, more: Record<string, unknown> = {}) => ({
  grants: { abilities: [{ ability, to: 'unit', picked, ...more }] },
})

/**
 * The Gladius Task Force with `detachmentRules` and two Enhancements a Captain may take, and one more for each of
 * `enhancementRules`, beside a Captain in Gravis Armour.
 */
function catalogueWith(
  detachmentRules: ReturnType<typeof rule>[],
  captainData: Record<string, unknown> = {},
  captainRules: ReturnType<typeof rule>[] = [],
  enhancementRules: ReturnType<typeof rule>[] = [],
): LoadedCatalogue {
  const enhancement = (name: string) =>
    record(name, { detachment: gladiusTaskForce.id, type: 'model', eligibility: { anyOf: [{ keywords: ['CAPTAIN'] }] } })
  const captainRecord = characterRecord('Captain in Gravis Armour', ['CHARACTER', 'GRAVIS', 'CAPTAIN'])
  const records: VsOnlyRecords = {
    definitions: {
      detachment: {
        [gladiusTaskForce.id]: record('Gladius Task Force', {
          faction: spaceMarines.faction,
          rules: detachmentRules.map((detachmentRule) => detachmentRule.id),
          enhancements: [beacon, cloak, ...enhancementRules.map((enhancementRule) => enhancementRule.id)],
        }),
      },
      unit: { [captain]: record(captainRecord.name, { ...captainRecord.data, ...captainData }) },
      model: { [`${captain}.captain`]: record('Captain in Gravis Armour', { unit: captain, min: 1, max: 1, wargear: {} }) },
      enhancement: {
        [beacon]: enhancement('Homing Beacon'),
        [cloak]: enhancement('Shroud Cloak'),
        ...Object.fromEntries(enhancementRules.map((enhancementRule) => [enhancementRule.id, enhancement(enhancementRule.name)])),
      },
    },
    factions: [
      {
        id: spaceMarines.faction,
        detachments: [
          {
            id: gladiusTaskForce.id,
            dp: 3,
            enhancements: [
              { id: beacon, points: 10 },
              { id: cloak, points: 10 },
              ...enhancementRules.map((enhancementRule) => ({ id: enhancementRule.id, points: 10 })),
            ],
          },
        ],
        units: [gravisCaptainPoints],
      },
    ],
    rules: [
      ...detachmentRules,
      ...captainRules,
      rule(beacon, 'Homing Beacon', pickedGrant('Infiltrators', { count: 1 }, { core: { ability: 'infiltrators' } })),
      rule(cloak, 'Shroud Cloak', { reserves: { exempt: true } }),
      ...enhancementRules,
    ],
  }
  return vsOnlyCatalogue(vsOnlyLoaded(records))
}

type ListPick = { entryId: string; held?: Partial<VsPick> } & Partial<Pick<RosterPick, 'startsIn'>>

/** Each unit of the list as the builder first adds it, with `held` on top, and the price of the list. */
function pricedList(loaded: LoadedCatalogue, picks: ListPick[]) {
  const units: RosterPick[] = picks.map(({ entryId, held, ...plan }) => ({
    entryId,
    vs: { ...vsFirstPickOf(loaded, gladiusList, entryId)!, ...held },
    ...plan,
  }))
  const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null, units }
  return { picks: units, units: calculateRosterPrice(list, loaded, null)!.units }
}

/** Each unit of the list as the price gives it. */
const pricedUnits = (loaded: LoadedCatalogue, picks: ListPick[]) => pricedList(loaded, picks).units

const squad = { entryId: intercessorSquad.entryId }
const captainHolding = (enhancement?: string) => ({ entryId: captainEntry, ...(enhancement ? { held: { enhancement } } : {}) })

describe('the units a rule offers for a deployment ability as the battle begins', () => {
  const dropRule = rule(
    dropAssault,
    'Drop Assault',
    pickedGrant(
      'Deep Strike',
      { count: 2, withinInches: 9, limited: true },
      { core: { ability: 'deep-strike' }, recipientKeywords: ['GRAVIS'] },
    ),
  )

  it('offers a Detachment rule’s pick to the unit whose keywords it names, with its bounds, and not to the unit beside it', () => {
    const [captainUnit, squadUnit] = pricedUnits(catalogueWith([dropRule]), [captainHolding(), squad])
    expect(captainUnit!.grantPicks).toEqual([{ rule: 'Drop Assault', ability: 'deep-strike', count: 2, withinInches: 9, limited: true }])
    expect(squadUnit!).not.toHaveProperty('grantPicks')
  })

  it('offers nothing to a unit that already has the ability, which still deploys by it', () => {
    const [captainUnit] = pricedUnits(catalogueWith([dropRule], { coreAbilities: [{ ability: 'deep-strike' }] }), [captainHolding()])
    expect(captainUnit!.formationOptions).toEqual(['deep-strike'])
    expect(captainUnit!).not.toHaveProperty('grantPicks')
  })

  it('offers the pick an Enhancement gives while a unit of the list holds it', () => {
    const loaded = catalogueWith([])
    const squadPicks = (captainPick: ReturnType<typeof captainHolding>) => pricedUnits(loaded, [captainPick, squad])[1]!.grantPicks
    expect(squadPicks(captainHolding(beacon))).toEqual([{ rule: 'Homing Beacon', ability: 'infiltrators', count: 1 }])
    expect(squadPicks(captainHolding(cloak))).toBeUndefined()
  })

  it('offers an Enhancement’s pick to the unit beside a bearer that already has the ability, and not to the bearer', () => {
    const loaded = catalogueWith([], { coreAbilities: [{ ability: 'infiltrators' }] })
    const [captainUnit, squadUnit] = pricedUnits(loaded, [captainHolding(beacon), squad])
    expect(captainUnit!.prebattleRules).toEqual(['infiltrators'])
    expect(captainUnit!).not.toHaveProperty('grantPicks')
    expect(squadUnit!.grantPicks).toEqual([{ rule: 'Homing Beacon', ability: 'infiltrators', count: 1 }])
  })

  it('offers each unit the first of a rule’s picks that fits it, and only that one', () => {
    const twoGrants = rule(dropAssault, 'Drop Assault', {
      grants: {
        abilities: [
          { ability: 'Deep Strike', to: 'unit', picked: { count: 2 }, core: { ability: 'deep-strike' }, recipientKeywords: ['GRAVIS'] },
          { ability: 'Infiltrators', to: 'unit', picked: { count: 1 }, core: { ability: 'infiltrators' } },
        ],
      },
    })
    expect(pricedUnits(catalogueWith([twoGrants]), [captainHolding(), squad]).map((unit) => unit.grantPicks)).toEqual([
      [{ rule: 'Drop Assault', ability: 'deep-strike', count: 2 }],
      [{ rule: 'Drop Assault', ability: 'infiltrators', count: 1 }],
    ])
  })

  it('offers a pick from each of two rules, though both give the same ability', () => {
    const flankRule = rule(flankGuard, 'Flank Guard', pickedGrant('Deep Strike', { count: 1 }, { core: { ability: 'deep-strike' } }))
    const [captainUnit] = pricedUnits(catalogueWith([dropRule, flankRule]), [captainHolding()])
    expect(captainUnit!.grantPicks).toEqual([
      { rule: 'Drop Assault', ability: 'deep-strike', count: 2, withinInches: 9, limited: true },
      { rule: 'Flank Guard', ability: 'deep-strike', count: 1 },
    ])
  })

  it('offers the pick a unit’s own ability gives, under that ability’s name, to the unit beside it', () => {
    const vanguardCall = `${captain}.vanguard-call`
    const callRule = rule(
      vanguardCall,
      'Vanguard Call',
      pickedGrant('Deep Strike', { count: 1 }, { core: { ability: 'deep-strike' }, recipientKeywords: ['TACTICUS'] }),
    )
    const [captainUnit, squadUnit] = pricedUnits(catalogueWith([], { abilities: [vanguardCall] }, [callRule]), [captainHolding(), squad])
    expect(captainUnit!).not.toHaveProperty('grantPicks')
    expect(squadUnit!.grantPicks).toEqual([{ rule: 'Vanguard Call', ability: 'deep-strike', count: 1 }])
  })

  it.each(['Stealth', 'Deep Strike'])('offers no pick for %s without a deployment core ability VS Data types', (ability) => {
    const untypedRule = rule(dropAssault, 'Drop Assault', pickedGrant(ability, { count: 1 }))
    expect(pricedUnits(catalogueWith([untypedRule]), [captainHolding(), squad]).map((unit) => unit.grantPicks)).toEqual([
      undefined,
      undefined,
    ])
  })
})

describe('the deployment abilities an Enhancement gives its bearer', () => {
  const grantOf = (grant: Record<string, unknown>) => ({ grants: { abilities: [grant] } })

  it('deploys its bearer by the core ability VS Data types for the grant, under whatever name the grant is written, and not the Captain without it', () => {
    const homer = id('teleport-homer')
    const loaded = catalogueWith(
      [],
      {},
      [],
      [rule(homer, 'Teleport Homer', grantOf({ ability: 'Teleport Strike', to: 'bearer', core: { ability: 'deep-strike' } }))],
    )
    const [bearer, plain] = pricedUnits(loaded, [captainHolding(homer), captainHolding()])
    expect([bearer, plain].map((unit) => [unit!.formationOptions, unit!.prebattleRules])).toEqual([
      [['deep-strike'], []],
      [[], []],
    ])
  })

  it('gives a bearer that leads no unit nothing its Enhancement grants only while it leads one', () => {
    const vanguard = id('vanguard-sigil')
    const loaded = catalogueWith(
      [],
      {},
      [],
      [
        rule(
          vanguard,
          'Vanguard Sigil',
          grantOf({ ability: 'Infiltrators', to: 'unit', whileAttached: true, core: { ability: 'infiltrators' } }),
        ),
      ],
    )
    const [bearer] = pricedUnits(loaded, [captainHolding(vanguard)])
    expect([bearer!.formationOptions, bearer!.prebattleRules]).toEqual([[], []])
  })
})

describe('the units that may arrive from reserves in round 1', () => {
  const early = (arrives: Record<string, unknown>, holder: 'captain' | 'detachment' = 'captain') => {
    const held = rule(`${captain}.vanguard-call`, 'Vanguard Call', { reserves: { arrives } })
    const loaded = holder === 'captain' ? catalogueWith([], { abilities: [held.id] }, [held]) : catalogueWith([held])
    return pricedUnits(loaded, [captainHolding(), squad]).map((unit) => unit.arrivesEarly)
  }

  it.each([
    ['the unit that holds a rule for itself', { fromRound: 1, to: 'unit' }, [true, undefined]],
    ['every unit a rule names', { fromRound: 1, to: 'friendly', recipientKeywords: ['TACTICUS'] }, [undefined, true]],
    ['none for a rule that starts in round 2', { fromRound: 2, to: 'unit' }, [undefined, undefined]],
    [
      'none for a conditional grant',
      { fromRound: 1, to: 'friendly', recipientKeywords: ['TACTICUS'], conditional: true },
      [undefined, undefined],
    ],
  ])('marks %s', (_, arrives, expected) => {
    expect(early(arrives)).toEqual(expected)
  })

  it('marks the units a Detachment rule names', () => {
    expect(early({ fromRound: 1, to: 'friendly', recipientKeywords: ['TACTICUS'] }, 'detachment')).toEqual([undefined, true])
  })
})

it('freezes the typed exclusion on a matching unit and keeps its existing reserve plan visible', () => {
  const loaded = catalogueWith([], { keywords: ['CHARACTER', 'GRAVIS', 'CAPTAIN', 'FORTIFICATION'] })
  loaded.vsRoster!.facts = {
    ...loaded.vsRoster!.facts,
    'core-rule:placing-units-in-strategic-reserves': { startingReserveExclusions: ['FORTIFICATION'] },
  }
  const { picks, units } = pricedList(loaded, [{ ...captainHolding(), startsIn: 'strategic-reserves' }, squad])
  const frozen = frozenUnits(picks, units, [])
  expect(frozen.map((unit) => unit.startingReservesExcluded)).toEqual([true, undefined])
  expect(startRows(frozen).rows.find((row) => row.card === 0)).toMatchObject({
    value: 'strategic-reserves',
    problem: 'this unit cannot start in Strategic Reserves',
  })
  expect(startedList(frozen).dropped).toEqual([])
})

it('projects a typed transport permission into the list and copies it into the battle', () => {
  const permission = { as: ['INFANTRY'], within: ['ADEPTUS ASTARTES'], space: 7 }
  const embark = rule(`${captain}.rides-as-infantry`, 'Rides as Infantry', { embarking: permission })
  const loaded = catalogueWith([], { abilities: [embark.id] }, [embark])
  const { picks, units } = pricedList(loaded, [captainHolding()])
  expect(units[0]?.embarksAs).toEqual([permission])

  const [frozen] = frozenUnits(picks, units, [])
  expect(frozen?.embarksAs).toEqual([permission])
  expect(frozen?.embarksAs?.[0]?.as).not.toBe(units[0]?.embarksAs?.[0]?.as)
  expect(frozen?.embarksAs?.[0]?.within).not.toBe(units[0]?.embarksAs?.[0]?.within)
})

describe('the units whose points stay out of the Strategic Reserves limit', () => {
  it('exempts the units a Detachment rule names, and not the unit beside them', () => {
    const flankRule = rule(flankGuard, 'Flank Guard', { reserves: { exemptUnits: ['TACTICUS'] } })
    const units = pricedUnits(catalogueWith([flankRule]), [captainHolding(), squad])
    expect(units.map((unit) => unit.strategicReserveExempt)).toEqual([undefined, true])
  })

  it('exempts the bearer of an Enhancement that says so, and no other unit', () => {
    const units = pricedUnits(catalogueWith([]), [captainHolding(cloak), captainHolding(beacon), captainHolding(), squad])
    expect(units.map((unit) => unit.strategicReserveExempt)).toEqual([true, undefined, undefined, undefined])
  })

  it('leaves an exempt bearer planned in Strategic Reserves out of the total the plan shows', () => {
    const reserved = { startsIn: 'strategic-reserves' as const }
    const { picks, units } = pricedList(catalogueWith([]), [
      { ...captainHolding(cloak), ...reserved },
      { ...captainHolding(), ...reserved },
      { ...squad, ...reserved },
    ])
    // The plain Captain's 90 and the squad's 85, not the bearer's 100.
    expect(startRows(frozenUnits(picks, units, [])).reservePoints).toBe(90 + 85)
  })
})
