import { expect, it } from 'vitest'
import type { Datasheet } from '../core/datasheet'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { rosterLoadoutDatasheets } from '../shared/rosterReads'
import { gladiusList, gladiusTaskForce, spaceMarines, vsOnlyLoaded, vsOnlyProfiled } from './vsOnly.fixtures'

const captain = 'space-marines.captain-in-gravis-armour'
/** The saved datasheet entry the frozen maps read as the Captain. */
const captainEntry = '152d-fdb1-dfcd-2251'
const rifle = `${captain}.boltstorm-rifle`
const improved = `${gladiusTaskForce.id}.master-crafted`
const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })

/** A Captain holding two alike rifles, and an Enhancement that improves one, with the empty combat reading VS Data gives it. */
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
          faction: spaceMarines.faction,
          coreAbilities: [],
          factionKeywords: ['ADEPTUS ASTARTES'],
          keywords: ['CHARACTER', 'IMPERIUM', 'INFANTRY', 'GRAVIS', 'ADEPTUS ASTARTES', 'CAPTAIN'],
          sizes: [1],
        }),
      },
      model: { [`${captain}.captain`]: record('Captain in Gravis Armour', { unit: captain, min: 1, max: 1, wargear: { [rifle]: 2 } }) },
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
        units: [{ id: captain, name: 'Captain in Gravis Armour', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 80 }] }] }],
      },
    ],
  }),
)

it('gives the list’s sheet and the simulator the same improved copy, and leaves nothing uncalculated', () => {
  const pick = {
    entryId: captainEntry,
    size: 1,
    choices: {},
    spreads: {},
    toggles: {},
    vs: { models: { [`${captain}.captain`]: 1 }, options: {}, enhancement: improved },
  }
  const { catalogueId, detachmentIds } = gladiusList
  const list = { catalogueId, entryId: captainEntry, detachmentIds: [...detachmentIds], picks: [pick], pickIndex: 0 }
  const fought = rosterCombatant(loaded, null, list)
  const lines = (sheet: Datasheet | null | undefined) =>
    sheet?.profiles
      .filter((profile) => profile.type === 'Ranged Weapons')
      .map((profile) => [profile.count, profile.name, profile.values.find((value) => value.name === 'S')?.value])
  const expected = [
    [1, 'Master-crafted (Boltstorm rifle)', '6'],
    [1, 'Boltstorm rifle', '4'],
  ]

  expect(lines(rosterLoadoutDatasheets(loaded, list, null)?.selected)).toEqual(expected)
  expect(lines(fought?.selected)).toEqual(expected)
  expect(fought?.rules.map((rule) => rule.name)).not.toContain('Master-crafted')
})
