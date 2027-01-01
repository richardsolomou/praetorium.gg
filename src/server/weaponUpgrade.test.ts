import { expect, it } from 'vitest'
import type { CustomUnit } from '../core/customUnits'
import type { Datasheet } from '../core/datasheet'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { rosterLoadoutDatasheets } from '../shared/rosterReads'
import {
  characterRecord,
  gladiusList,
  gladiusTaskForce,
  gravisCaptain,
  pricedUnit,
  spaceMarines,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'
import { record } from '../core/vsRecord.fixtures'
import { upgradedFrom } from '../core/upgradedWeapon'

const { unit: captain, entryId: captainEntry } = gravisCaptain
const aide = `${captain}.aide`
const bearer = `${captain}.captain`
const rifle = `${captain}.boltstorm-rifle`
const improved = `${gladiusTaskForce.id}.master-crafted`

/** Two models carrying the same rifle. Only the Captain can take the upgrade. */
const loaded = vsOnlyProfiled(
  vsOnlyLoaded({
    rules: [
      {
        kind: 'ability',
        id: improved,
        aliases: [],
        name: 'Master-crafted',
        summary: 'One boltstorm rifle of the bearer gets +2 S.',
        data: {
          ruleType: 'enhancement',
          facts: {
            format: 'vs-data-facts',
            version: '1',
            fields: {
              weaponUpgrade: { weapon: 'Boltstorm rifle', add: { strength: 2 } },
              weaponUpgradeTargets: [{ kind: 'wargear', id: rifle }],
              combat: {
                readings: [{ roles: ['attacker'] }],
                trees: [[{ reading: 0 }]],
                contexts: { 'own.one.known': 0, 'own.many.known': 0 },
              },
            },
          },
        },
      },
    ],
    definitions: {
      unit: {
        [captain]: record('Captain in Gravis Armour', {
          ...characterRecord('Captain in Gravis Armour', ['GRAVIS']).data,
          sizes: [2],
          conditionalKeywords: [{ keywords: ['CAPTAIN'], when: { wargear: rifle } }],
        }),
      },
      model: {
        [aide]: record('Aide', { unit: captain, min: 1, max: 1, wargear: { [rifle]: 1 } }),
        [bearer]: record('Captain in Gravis Armour', {
          unit: captain,
          min: 1,
          max: 1,
          keywords: ['CHARACTER'],
          wargear: { [rifle]: 1 },
        }),
      },
      wargear: { [rifle]: record('Boltstorm rifle') },
      enhancement: {
        [improved]: record('Master-crafted', { detachment: gladiusTaskForce.id, eligibility: { anyOf: [{ keywords: ['CAPTAIN'] }] } }),
      },
      'unit-profile': {
        [`${captain}.line`]: record('Captain in Gravis Armour', {
          unit: captain,
          movement: 5,
          toughness: 6,
          save: 3,
          wounds: 6,
          leadership: 6,
          objectiveControl: 1,
        }),
      },
      'weapon-profile': {
        [rifle]: record('Boltstorm rifle', {
          unit: captain,
          wargear: rifle,
          range: 24,
          attacks: 3,
          skill: 2,
          strength: 4,
          armourPenetration: -1,
          damage: 1,
        }),
      },
    },
    factions: [
      {
        id: spaceMarines.faction,
        detachments: [],
        units: [pricedUnit(captain, 'Captain in Gravis Armour', 2, 80)],
      },
    ],
  }),
)

/** The Captain with the Enhancement, as the list's sheet and the simulator read it. */
const read = (custom?: CustomUnit, bought = true) => {
  const pick = {
    entryId: captainEntry,
    size: 2,
    choices: {},
    spreads: {},
    toggles: {},
    vs: { models: { [aide]: 1, [bearer]: 1 }, options: {}, ...(bought ? { enhancement: improved } : {}) },
    ...(custom ? { custom } : {}),
  }
  const { catalogueId, detachmentIds } = gladiusList
  const list = { catalogueId, entryId: captainEntry, detachmentIds: [...detachmentIds], picks: [pick], pickIndex: 0 }
  const view = rosterLoadoutDatasheets(loaded, list, null)
  return { card: view?.selected, carriers: view?.carriers, fought: rosterCombatant(loaded, null, list) }
}
const lines = (sheet: Datasheet | null | undefined) =>
  sheet?.profiles
    .filter((profile) => profile.type === 'Ranged Weapons')
    .map((profile) => [profile.count, profile.name, profile.values.find((value) => value.name === 'S')?.value])

it('upgrades the eligible model’s rifle on the list and simulator, even when another carrier is listed first', () => {
  const { card, carriers, fought } = read()
  const expected = [
    [1, 'Master-crafted (Boltstorm rifle)', '6'],
    [1, 'Boltstorm rifle', '4'],
  ]

  expect(lines(card)).toEqual(expected)
  expect(lines(fought?.selected)).toEqual(expected)
  for (const armed of [carriers, fought?.carriers]) {
    expect(armed?.map(({ model }) => model)).toEqual([aide, bearer])
    expect(
      armed?.filter(({ weapons }) => weapons.some(({ profileIds }) => profileIds?.some(upgradedFrom))).map(({ model }) => model),
    ).toEqual([bearer])
  }
  expect(fought?.rules.map((rule) => rule.name)).not.toContain('Master-crafted')
  const without = read(undefined, false)
  expect([lines(without.card), lines(without.fought?.selected)]).toEqual([[[2, 'Boltstorm rifle', '4']], [[2, 'Boltstorm rifle', '4']]])
  expect(without.card?.abilities.some(({ vsDataId }) => vsDataId === improved)).toBe(false)
})

it('improves a custom unit’s changed weapon on top of its custom value', () => {
  const { card, fought } = read({ weapons: { [rifle]: { strength: 5 } } })
  const expected = [
    [1, 'Master-crafted (Boltstorm rifle)', '7'],
    [1, 'Boltstorm rifle', '5'],
  ]

  expect([lines(card), lines(fought?.selected)]).toEqual([expected, expected])
})
