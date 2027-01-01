import { describe, expect, it } from 'vitest'
import type { CombatFacts } from '../core/combatReading'
import { combatRuleChoices } from '../core/combatRules'
import type { RosterPick } from '../core/roster'
import { frozenCombatants, frozenCombatIn } from '../shared/frozenCombat'
import type { LoadedRules } from '../shared/rules'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import {
  characterRecord,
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

const army = spaceMarines.faction
const creed = `${army}.creed`
const voice = `${army}.voice`
const oath = `${army}.oath`
const banner = `${gravisCaptain.unit}.banner`
const screen = `${gravisCaptain.unit}.screen`
const own = (name: string) => `${intercessorSquad.unit}.${name}`
// A shooting bonus read in every placement a unit's own copy, the army's copy or a neighbour's copy takes.
const placements = ['unit', 'detachment', 'nearby'].flatMap((scope) => ['1:1', '1:0', '0:1', '0:0'].map((key) => [`${scope}:${key}`, [0]]))
const shooting = (judging: Record<string, unknown>) => ({
  combat: {
    judging: { target: null, ...judging },
    readings: Object.fromEntries(placements),
    leaves: [
      {
        compiled: { choices: [{ label: 'Active', effects: [{ role: 'attacker', phases: ['ranged'] }] }], defaultChoice: 1 },
        legacy: [],
        legacyDefault: 0,
        roles: ['attacker'],
      },
    ],
  } as unknown as CombatFacts,
})
const feelNoPain = (grant: Record<string, unknown>) => textFactsOfVsData({ grants: { abilities: [grant] } })

// The Captain prints the Creed and the Voice on his datasheet, but not the Oath, and brings a Banner for the units around
// him. The squad types its own Feel No Pain 6+, holds four rules that grant one, and one that grants Stealth.
const captain = characterRecord('Captain in Gravis Armour', ['CHARACTER', 'GRAVIS', 'CAPTAIN'])
const released = vsOnlyLoaded(
  joinedRecords(squadProfileRecords, gravisCaptainRecords, {
    definitions: {
      faction: { [army]: { name: 'Adeptus Astartes', data: { formatVersion: 2, armyRules: [creed, voice, oath] } } },
      unit: {
        [gravisCaptain.unit]: { ...captain, data: { ...captain.data, armyRules: [creed, voice], abilities: [banner, screen] } },
        [intercessorSquad.unit]: squadRecordWith({
          coreAbilities: [{ ability: 'feel-no-pain', threshold: 6 }],
          abilities: [own('bulwark'), own('drilled'), own('ward'), own('stance'), own('veil')],
        }),
      },
    },
    factions: [{ id: army, detachments: [], units: [gravisCaptainPoints] }],
  }),
)
const loaded = vsOnlyProfiled({
  ...released,
  vsRoster: {
    ...released.vsRoster!,
    facts: {
      [`ability:${creed}`]: shooting({ recipient: true }),
      [`ability:${voice}`]: shooting({ orders: { target: null } }),
      [`ability:${oath}`]: shooting({}),
      [`ability:${banner}`]: shooting({ recipient: true }),
      [`ability:${screen}`]: textFactsOfVsData({
        grants: {
          abilities: [{ ability: 'Stealth', core: { ability: 'stealth' }, to: 'models', models: 'INFANTRY', whileAttached: true }],
        },
      }),
      'ability:core.stealth': textFactsOfVsData({
        combat: {
          readings: [
            {
              choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged'], rolls: { hitModifier: -1 } }] }],
              default: 1,
              roles: ['defender'],
            },
          ],
          trees: [[{ reading: 0 }]],
          contexts: { 'own.one.known': 0, 'own.many.known': 0 },
        },
      }),
      [`ability:${own('bulwark')}`]: feelNoPain({ ability: 'Feel No Pain 5+', to: 'leader' }),
      [`ability:${own('drilled')}`]: feelNoPain({ ability: 'Feel No Pain 5+', to: 'models', models: 'INTERCESSOR SERGEANT' }),
      [`ability:${own('ward')}`]: feelNoPain({ ability: 'Feel No Pain 4+', to: 'leader', against: ['mortal-wounds'] }),
      [`ability:${own('stance')}`]: feelNoPain({ ability: 'Feel No Pain 4+', to: 'leader', option: 'Hold', conditional: true }),
      [`ability:${own('veil')}`]: feelNoPain({ ability: 'Stealth', to: 'leader' }),
    },
    abilities: {
      records: { byId: {}, bySheet: {} },
      names: {
        [creed]: 'Creed',
        [voice]: 'Voice',
        [oath]: 'Oath',
        [banner]: 'Banner',
        [screen]: 'Screen',
        [own('bulwark')]: 'Bulwark',
        [own('drilled')]: 'Drilled',
        [own('ward')]: 'Ward',
        [own('stance')]: 'Stance',
        [own('veil')]: 'Veil',
      },
    },
  },
})
const rules = {
  factionKeys: new Map(),
  byDetachment: new Map(),
  detachmentDetails: new Map(),
  core: [],
  coreDetails: [],
} as Partial<LoadedRules> as LoadedRules
const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] as string[] }
const pickOf = (entryId: string): RosterPick => ({ entryId, vs: vsFirstPickOf(loaded, list, entryId)! })
const squad = pickOf(intercessorSquad.entryId)
const leader = pickOf(gravisCaptain.entryId)
const led = { ...leader, attachedTo: 0 }
// Read in each test, so a mutation run attributes what it reaches to that test.
const fought = (picks: RosterPick[]) => rosterCombatant(loaded, rules, { ...list, picks, pickIndex: 0 })!.rules
const armyRules = (picks: RosterPick[]) =>
  fought(picks)
    .filter((rule) => rule.id.startsWith('army:'))
    .map(({ vsDataId, scope }) => [vsDataId, scope])

describe("the army's rules beside a unit's and its leader's own copies", () => {
  // The Captain's copy of the Creed reaches the whole unit he leads, so the army's copy would count it twice.
  it('leaves an army rule to the copy of the leader that leads the unit, and not to a leader that stands apart', () =>
    expect([armyRules([squad, led]), armyRules([squad, leader])]).toEqual([
      [
        [voice, 'unit'],
        [oath, 'detachment'],
      ],
      [
        [creed, 'detachment'],
        [voice, 'unit'],
        [oath, 'detachment'],
      ],
    ]))

  it("fields Orders as the army's own beside an officer's copy, which any other army rule's copy stands in for", () =>
    expect([
      armyRules([leader]),
      fought([leader])
        .filter((rule) => rule.name === 'Creed' || rule.name === 'Voice')
        .map((rule) => [rule.name, rule.id.split(':')[0]]),
    ]).toEqual([
      [
        [voice, 'unit'],
        [oath, 'detachment'],
      ],
      [
        ['Creed', 'unit'],
        ['Voice', 'army'],
      ],
    ]))
})

describe("another unit's abilities a unit fields as support", () => {
  // The Creed also reaches the units around its bearer, but an army rule a datasheet prints is the army's, not support.
  it("offers a nearby unit's own ability by its VS Data record, and none of the army rules its datasheet prints", () =>
    expect(
      fought([squad, leader])
        .filter((rule) => rule.id.startsWith('roster:'))
        .map(({ name, source, scope }) => [name, source, scope]),
    ).toEqual([['Banner', 'Captain in Gravis Armour', 'nearby']]))
})

it('reads the attached leader’s Stealth grant for the squad’s Infantry, including when the squad is a companion', () => {
  const projection = (picks: RosterPick[], pickIndex: number) => rosterCombatant(loaded, rules, { ...list, picks, pickIndex })!
  const fromSquad = projection([squad, led], 0)
  const fromLeader = projection([squad, led], 1)
  expect(fromSquad.attachmentErrors).toEqual([])
  expect(fromLeader.attachmentErrors).toEqual([])
  const penalty = (held: ReturnType<typeof fought>) =>
    held
      .filter((rule) => rule.coreAbility === 'stealth')
      .flatMap(combatRuleChoices)
      .flatMap((choice) => choice.effects)
      .map((effect) => effect.options?.hitModifier)
  const squadBesideLeader = fromLeader.companions.find(({ pickIndex }) => pickIndex === 0)!
  expect(penalty(fromSquad.rules)).toEqual([-1])
  expect(penalty(squadBesideLeader.rules)).toEqual([-1])
  expect(penalty(projection([squad, leader], 0).rules)).toEqual([])
})

describe("a unit's own Feel No Pain", () => {
  it('counts its typed one and an unconditional grant of one to its leader or some models, but none under a condition or an option', () =>
    expect(
      fought([squad])
        .filter((rule) => rule.id.startsWith('unit:'))
        .map(({ name, included }) => [name, included]),
    ).toEqual([
      ['Feel No Pain 6+', true],
      ['Bulwark', true],
      ['Drilled', true],
      ['Ward', false],
      ['Stance', false],
      ['Veil', false],
    ]))
})

describe('a squad split from a Leader still on the table', () => {
  const picks = [squad, led]
  const apart = [squad, leader]
  const freeze = (splittable: number[]) => frozenCombatIn(loaded, rules, { ...list, picks }, undefined, undefined, splittable)
  const banners = (rulesHeld: readonly { name: string; id: string }[] | undefined) =>
    rulesHeld?.filter((rule) => rule.name === 'Banner').map((rule) => rule.id)

  it("keeps the Leader's rules for the units around him, as the catalogue reads the squad apart", () => {
    const read = frozenCombatants(freeze([0]), picks, [0], [], { picks: apart, split: [0] })
    expect(read?.[0]?.companions).toEqual([])
    expect(banners(read?.[0]?.rules)).toHaveLength(1)
    expect(banners(read?.[0]?.rules)).toEqual(banners(fought(apart)))
    // Once he falls they no longer reach it.
    expect(banners(frozenCombatants(freeze([0]), picks, [0], [1], { picks: apart, split: [0] })?.[0]?.rules)).toEqual([])
  })

  it('leaves a freeze without that projection, and the Leader once his own half is gone, to the catalogue', () => {
    expect(frozenCombatants(freeze([]), picks, [0], [], { picks: apart, split: [0] })).toBeNull()
    expect(frozenCombatants(freeze([0]), picks, [1], [], { picks: apart, split: [0] })).toBeNull()
  })

  it('reads the Leader’s own datasheet once he falls as before, in a battle that never split his squad', () => {
    // An opened datasheet keeps its fallen unit's own pick active, with its attachment already cut.
    const read = (split: number[]) => frozenCombatants(freeze([0]), picks, [1], [], { picks: apart, split })
    expect(read([])?.[0]?.companions).toHaveLength(1)
    expect(read([0])).toBeNull()
  })

  it('freezes and reads a list no transport splits as before', () => {
    const {
      units: { '0:apart': _apart, ...units },
    } = freeze([0])
    expect(freeze([]).units).toEqual(units)
    expect(frozenCombatIn(loaded, rules, { ...list, picks }).units).toEqual(units)
    expect(frozenCombatants(freeze([]), picks, [0], [], { picks: apart, split: [] })?.[0]?.companions).toHaveLength(1)
  })
})
