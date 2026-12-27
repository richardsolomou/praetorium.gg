import { describe, expect, it } from 'vitest'
import type { RosterPick, VsPick } from '../core/roster'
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

/** The Gladius Task Force with `detachmentRules` and two Enhancements a Captain may take, beside a Captain in Gravis Armour. */
function catalogueWith(detachmentRules: ReturnType<typeof rule>[], captainData: Record<string, unknown> = {}): LoadedCatalogue {
  const enhancement = (name: string) =>
    record(name, { detachment: gladiusTaskForce.id, type: 'model', eligibility: { anyOf: [{ keywords: ['CAPTAIN'] }] } })
  const captainRecord = characterRecord('Captain in Gravis Armour', ['CHARACTER', 'GRAVIS', 'CAPTAIN'])
  const records: VsOnlyRecords = {
    definitions: {
      detachment: {
        [gladiusTaskForce.id]: record('Gladius Task Force', {
          faction: spaceMarines.faction,
          rules: detachmentRules.map((detachmentRule) => detachmentRule.id),
          enhancements: [beacon, cloak],
        }),
      },
      unit: { [captain]: record(captainRecord.name, { ...captainRecord.data, ...captainData }) },
      model: { [`${captain}.captain`]: record('Captain in Gravis Armour', { unit: captain, min: 1, max: 1, wargear: {} }) },
      enhancement: { [beacon]: enhancement('Homing Beacon'), [cloak]: enhancement('Shroud Cloak') },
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
            ],
          },
        ],
        units: [gravisCaptainPoints],
      },
    ],
    rules: [
      ...detachmentRules,
      rule(beacon, 'Homing Beacon', pickedGrant('Infiltrators', { count: 1 })),
      rule(cloak, 'Shroud Cloak', { reserves: { exempt: true } }),
    ],
  }
  return vsOnlyCatalogue(vsOnlyLoaded(records))
}

/** Each unit of the list as the builder first adds it, with `held` on top, as the price gives it. */
function pricedUnits(loaded: LoadedCatalogue, picks: { entryId: string; held?: Partial<VsPick> }[]) {
  const units: RosterPick[] = picks.map(({ entryId, held }) => ({
    entryId,
    vs: { ...vsFirstPickOf(loaded, gladiusList, entryId)!, ...held },
  }))
  const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null, units }
  return calculateRosterPrice(list, loaded, null)!.units
}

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

  it('offers no pick for an ability that deploys nothing', () => {
    const stealthRule = rule(dropAssault, 'Drop Assault', pickedGrant('Stealth', { count: 1 }))
    expect(pricedUnits(catalogueWith([stealthRule]), [captainHolding(), squad]).map((unit) => unit.grantPicks)).toEqual([
      undefined,
      undefined,
    ])
  })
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
})
