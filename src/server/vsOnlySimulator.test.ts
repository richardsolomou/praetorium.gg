import { describe, expect, it } from 'vitest'
import { calculateCombat, DEFAULT_COMBAT_OPTIONS } from '../core/combat'
import { noExclusions } from '../core/combatMatchup'
import { activeCombatRules } from '../core/combatRules'
import { combatAttacks } from '../core/combatScenario'
import { combatUnitTarget } from '../core/combatUnit'
import type { RosterPick } from '../core/roster'
import { combatLoadoutSpace } from '../shared/combatLoadouts'
import { combatUnitsFor } from '../shared/combatUnits'
import { datasheetReminderAbilities } from '../shared/reminderAbilities'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { vsDefinitionsOf } from '../shared/vsDataBuild'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { vsReferenceUnitSheet } from '../shared/vsOnlySheet'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import {
  characterRecord,
  gladiusTaskForce,
  gravisCaptain,
  intercessorSquad,
  pricedUnit,
  spaceMarines,
  squadCommand,
  squadCommandRecords,
  squadProfileRecords,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'
import { record } from '../core/vsRecord.fixtures'

const squad = intercessorSquad.unit
const wargear = (name: string) => `${squad}.${name}`
const { unit: captain, entryId: captainEntry } = gravisCaptain
// A Lieutenant who leads the squad only with a jump pack, which he first takes without.
const lieutenant = 'space-marines.lieutenant'
const jumpPack = `${lieutenant}.jump-pack`
// A Chaplain who leads units of a keyword the Gladius Task Force gives the squad, as Bridgehead makes Scions BATTLELINE.
const chaplain = 'space-marines.chaplain'
const chaplainEntry = 'dfb5-f763-308d-e0d9'
const gun = { range: 24, attacks: 2, skill: 3, strength: 4, armourPenetration: -1, damage: 1 }
const weapon = (piece: string, name: string, changed: Record<string, unknown> = {}) =>
  record(name, { unit: squad, wargear: piece, ...gun, ...changed })

/**
 * The seed's Intercessor Squad with the stat lines VS Data prints for it and a rule of its own, a Captain in Gravis Armour
 * who leads it and that Lieutenant, on a rules version with no catalogue tree: their saved entry IDs name no datasheet, so
 * only their VS picks stand for them.
 */
const released = vsOnlyLoaded({
  rules: squadCommandRecords.rules,
  definitions: {
    unit: {
      [squad]: record('Intercessor Squad', {
        faction: spaceMarines.faction,
        coreAbilities: [],
        factionKeywords: ['ADEPTUS ASTARTES'],
        keywords: ['BATTLELINE', 'IMPERIUM', 'INFANTRY', 'TACTICUS', 'ADEPTUS ASTARTES', 'INTERCESSOR SQUAD'],
        sizes: [5, 10],
        abilities: [squadCommand],
        conditionalKeywords: [{ keywords: ['VANGUARD'], when: { detachment: gladiusTaskForce.id } }],
      }),
      [captain]: characterRecord('Captain in Gravis Armour', ['CHARACTER', 'GRAVIS', 'CAPTAIN']),
      [chaplain]: characterRecord('Chaplain', ['CHARACTER', 'CHAPLAIN']),
      [lieutenant]: characterRecord('Lieutenant', ['CHARACTER', 'TACTICUS', 'LIEUTENANT']),
    },
    model: {
      [`${captain}.captain`]: record('Captain in Gravis Armour', { unit: captain, min: 1, max: 1, wargear: {} }),
      [`${lieutenant}.lieutenant`]: record('Lieutenant', { unit: lieutenant, min: 1, max: 1, wargear: {} }),
      [`${chaplain}.chaplain`]: record('Chaplain', { unit: chaplain, min: 1, max: 1, wargear: {} }),
    },
    wargear: { [jumpPack]: record('Jump Pack') },
    'roster-option': {
      [`${lieutenant}.jump-pack-option`]: record('Jump Pack', {
        unit: lieutenant,
        carrier: `${lieutenant}.lieutenant`,
        per: 'carrier',
        choose: { min: 0, max: 1 },
        choices: [jumpPack],
      }),
    },
    attachment: {
      [captain]: record('Captain in Gravis Armour', { unit: captain, leads: [squad] }),
      [lieutenant]: record('Lieutenant', {
        unit: lieutenant,
        conditional: [{ role: 'leads', units: [squad], when: { withWargear: [jumpPack] } }],
      }),
      [chaplain]: record('Chaplain', { unit: chaplain, conditional: [{ role: 'leads', keywords: ['VANGUARD'] }] }),
    },
    'unit-profile': squadProfileRecords.definitions!['unit-profile']!,
    'weapon-profile': {
      [wargear('bolt-rifle')]: weapon(wargear('bolt-rifle'), 'Bolt Rifle'),
      [wargear('chainsword')]: weapon(wargear('chainsword'), 'Chainsword', { range: 'melee', attacks: 4, armourPenetration: 0 }),
      [wargear('grenade-launcher')]: weapon(intercessorSquad.grenadeLauncher, 'Grenade Launcher', { attacks: 1, strength: 9 }),
    },
  },
  factions: [
    {
      id: spaceMarines.faction,
      detachments: [],
      units: [
        pricedUnit(captain, 'Captain in Gravis Armour', 1, 90),
        pricedUnit(lieutenant, 'Lieutenant', 1, 65),
        pricedUnit(chaplain, 'Chaplain', 1, 60),
      ],
    },
  ],
})
const loaded = vsOnlyProfiled(released)
const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] as string[] }
// Five Intercessors as a saved list holds them, the Sergeant's Bolt Rifle swapped for a Chainsword.
const swapped: RosterPick = {
  entryId: intercessorSquad.entryId,
  vs: {
    ...vsFirstPickOf(loaded, list, intercessorSquad.entryId)!,
    options: { [`${squad}.intercessor-sergeant-bolt-rifle`]: { [wargear('chainsword')]: 1 } },
  },
}
const fielded = () => rosterCombatant(loaded, null, { ...list, picks: [swapped], pickIndex: 0 })
const armed = (carriers: { name: string; models: number; weapons: { name: string; count: number }[] }[]) =>
  carriers.map((carrier) => [carrier.name, carrier.models, carrier.weapons.map((piece) => [piece.name, piece.count])])

describe('the simulator on a rules version with no catalogue tree', () => {
  it("fields a book datasheet's VS pick on the models, wargear and stat lines VS Data gives it", () => {
    const unit = fielded()
    expect({
      models: unit?.models,
      carriers: unit && armed(unit.carriers),
      lines: unit?.selected.profiles.map((profile) => [profile.type, profile.name, profile.count ?? null]),
    }).toEqual({
      models: 5,
      carriers: [
        [
          'Intercessor',
          4,
          [
            ['Bolt Pistol', 4],
            ['Bolt Rifle', 4],
            ['Knives and Fists', 4],
          ],
        ],
        [
          'Intercessor Sergeant',
          1,
          [
            ['Bolt Pistol', 1],
            ['Knives and Fists', 1],
            ['Chainsword', 1],
          ],
        ],
      ],
      lines: [
        ['Unit', 'Intercessor Squad', null],
        ['Ranged Weapons', 'Bolt Rifle', 4],
        ['Melee Weapons', 'Chainsword', 1],
      ],
    })
  })

  it('fights with those weapons, against its own stat line', () => {
    const unit = fielded()!
    const attacker = { sheet: unit.selected, carriers: unit.carriers, models: unit.models }
    const { target } = combatUnitTarget(attacker)
    const attacks = combatAttacks(
      { ...attacker, rules: activeCombatRules(unit.rules, {}) },
      { keywords: [], rules: [] },
      {},
      noExclusions(),
    )
    const mean = (phase: 'ranged' | 'melee') =>
      calculateCombat({ ...attacks[phase].base!, target: target!, options: { ...DEFAULT_COMBAT_OPTIONS, phase } }).meanDamage
    // Eight Bolt Rifle shots hitting on 3+, wounding on 4+ and saved on 4+; four Chainsword attacks saved on 3+.
    expect(mean('ranged')).toBeCloseTo(4 / 3, 6)
    expect(mean('melee')).toBeCloseTo(4 / 9, 6)
  })

  // A battle freezes the sheet, so its defence reads the typed roll its row holds rather than the name it prints.
  it('holds the Feel No Pain VS Data types for the unit on the row it prints', () => {
    const unit = vsDefinitionsOf(loaded)!.get('unit', squad)!
    const typed = { ability: 'feel-no-pain' as const, threshold: 5 }
    const typing = { ...unit, data: { ...unit.data, coreAbilities: [typed] } }
    const sheet = vsReferenceUnitSheet(loaded, list.catalogueId, intercessorSquad.entryId, typing)!
    expect(sheet.abilities.find((ability) => ability.name === 'Feel No Pain 5+')).toMatchObject({ kind: 'core', core: typed })
  })

  it('uses typed core slots, Support and Firing Deck even when the titles disagree', () => {
    const namesake = `${squad}.namesake`
    const support = `${squad}.support`
    const transportNamesake = `${squad}.transport-namesake`
    const sharedNamesake = `${squad}.shared-namesake`
    const source = loaded.vsRoster!
    const unit = source.construction.definitions.unit![squad]!
    const links = source.abilities ?? { records: { byId: {}, bySheet: {} }, names: {} }
    const current = {
      ...loaded,
      vsRoster: {
        ...source,
        construction: {
          ...source.construction,
          release: '1.19.0',
          definitions: {
            ...source.construction.definitions,
            unit: {
              ...source.construction.definitions.unit,
              [squad]: record(unit.name, {
                ...unit.data,
                abilities: [namesake, support, transportNamesake, sharedNamesake, 'core.firing-deck'],
                coreAbilities: [{ ability: 'infiltrators' }, { ability: 'support' }],
              }),
            },
            'transport-profile': {
              [squad]: record(unit.name, {
                unit: squad,
                firingDeck: 2,
                capacityAbility: transportNamesake,
                splitAbility: transportNamesake,
              }),
            },
          },
        },
        abilities: {
          ...links,
          unitRules: { [squad]: ['shared.super-heavy-walker'] },
          names: {
            ...links.names,
            [namesake]: 'Infiltrators',
            [support]: 'Renamed Support',
            [transportNamesake]: 'Firing Deck 2',
            [sharedNamesake]: 'Super-Heavy Walker',
          },
        },
        facts: {
          ...source.facts,
          [`ability:${support}`]: { attachment: { kind: 'support' as const, names: ['Scout Squad'] } },
          [`ability:${transportNamesake}`]: { splitsUnit: { selectors: ['SCOUT SQUAD'] } },
        },
      },
    }
    const typing = vsDefinitionsOf(current)!.get('unit', squad)!
    const sheet = vsReferenceUnitSheet(current, list.catalogueId, intercessorSquad.entryId, typing)!
    expect(sheet.abilities.filter(({ kind }) => kind === 'core')).toMatchObject([
      { core: { ability: 'infiltrators' } },
      { id: 'core-ability:firing-deck', name: 'Firing Deck 2' },
      { id: 'core-ability:super-heavy-walker' },
      { vsDataId: support, core: { ability: 'support' } },
    ])
    expect(sheet.abilities.find(({ vsDataId }) => vsDataId === namesake)?.kind).toBe('datasheet')
    // Splitting a squad is settled in battle setup, so the card says nothing more for the phase sheet.
    expect(sheet.capacityAbility).toEqual({ id: transportNamesake, only: true })

    const infiltrators = 'core-ability:infiltrators'
    const afterRemoving = (id: string) => {
      const pick = { ...swapped, custom: { removed: [{ id, name: 'Infiltrators' }] } }
      const fought = rosterCombatant(current, null, { ...list, picks: [pick], pickIndex: 0 })!
      return fought.selected.abilities.map((row) => row.vsDataId ?? row.id).filter((key) => key === namesake || key === infiltrators)
    }
    expect(afterRemoving(infiltrators)).toEqual([namesake])
    expect(afterRemoving(namesake)).toEqual([infiltrators])
  })

  it('uses the core slot link when two held records have the same title and attachment role', () => {
    const support = `${squad}.support`
    const namesake = `${squad}.other-support`
    const source = loaded.vsRoster!
    const unit = source.construction.definitions.unit![squad]!
    const links = source.abilities ?? { records: { byId: {}, bySheet: {} }, names: {} }
    const construction = source.construction
    const slot = { ability: 'support', record: { kind: 'ability', id: support } }
    const attachment = { kind: 'support' as const, names: ['Scout Squad'] }
    const current = {
      ...loaded,
      vsRoster: {
        ...source,
        construction: {
          ...construction,
          release: '1.20.0',
          definitions: {
            ...construction.definitions,
            unit: {
              ...construction.definitions.unit,
              [squad]: record(unit.name, { ...unit.data, abilities: [support, namesake], coreAbilities: [slot] }),
            },
          },
        },
        abilities: { ...links, names: { ...links.names, [support]: 'Support', [namesake]: 'Support' } },
        facts: { ...source.facts, [`ability:${support}`]: { attachment }, [`ability:${namesake}`]: { attachment } },
      },
    }
    const typing = vsDefinitionsOf(current)!.get('unit', squad)!
    const sheet = vsReferenceUnitSheet(current, list.catalogueId, intercessorSquad.entryId, typing)!
    expect(sheet.abilities.filter(({ name }) => name === 'Support')).toMatchObject([
      { kind: 'core', vsDataId: support, core: slot },
      { kind: 'datasheet', vsDataId: namesake },
    ])
  })

  it('keeps the models and recorded defence of a linked Feel No Pain slot', () => {
    const defence = `${squad}.feel-no-pain`
    const source = loaded.vsRoster!
    const unit = source.construction.definitions.unit![squad]!
    const links = source.abilities ?? { records: { byId: {}, bySheet: {} }, names: {} }
    const slots = ['intercessor-sergeant', 'intercessor'].map((model, index) => ({
      ability: 'feel-no-pain',
      threshold: index === 0 ? 5 : 6,
      models: [`${squad}.${model}`],
      record: { kind: 'ability', id: defence },
    }))
    const current = {
      ...loaded,
      vsRoster: {
        ...source,
        construction: {
          ...source.construction,
          release: '1.20.0',
          definitions: {
            ...source.construction.definitions,
            unit: {
              ...source.construction.definitions.unit,
              [squad]: record(unit.name, { ...unit.data, abilities: [defence], coreAbilities: slots }),
            },
          },
        },
        abilities: { ...links, names: { ...links.names, [defence]: 'Feel No Pain' } },
        facts: {
          ...source.facts,
          [`ability:${defence}`]: textFactsOfVsData({
            combat: {
              readings: [
                {
                  choices: [
                    {
                      conditions: [],
                      effects: [{ role: 'defender', attacks: ['ranged'], feelNoPain: 5, modelKeywords: ['INTERCESSOR SERGEANT'] }],
                    },
                  ],
                  default: 1,
                },
              ],
              trees: [[{ reading: 0 }]],
              contexts: { 'own.many.known': 0 },
            },
          }),
        },
      },
    }
    const combatant = rosterCombatant(current, null, { ...list, picks: [swapped], pickIndex: 0 })!
    expect(combatant.selected.abilities.filter(({ vsDataId }) => vsDataId === defence).map(({ core }) => core)).toEqual(slots)
    const rules = combatant.rules.filter(({ choiceRuleRecord }) => choiceRuleRecord === `ability:${defence}`)
    expect(rules).toHaveLength(1)
    expect(rules[0]?.included).toBe(false)
    expect(activeCombatRules(rules, {})[0]?.effects).toMatchObject([{ feelNoPain: 5, modelKeywords: ['INTERCESSOR SERGEANT'] }])
  })

  it('searches its loadouts: one Intercessor in five may take the Grenade Launcher, and carries it', () => {
    const space = combatLoadoutSpace(loaded, { ...list, picks: [swapped], pickIndex: 0 })
    const launcher = space?.choices.flat().find((option) => option.entry === intercessorSquad.grenadeLauncher)
    // The search fires a swapped-in weapon by the profile its carrier names among the space's weapons, which VS Data
    // joins to a book entry only through the catalogue tree, so here it reads them by the pick's unit.
    const profiles = new Map(space?.weapons.map((profile) => [profile.id, profile.name]))
    const fired = launcher?.carriers.flatMap((carrier) =>
      carrier.weapons.flatMap((piece) => piece.profileIds ?? []).map((id) => profiles.get(id)),
    )
    expect([...new Set(fired)].toSorted((left, right) => String(left).localeCompare(String(right)))).toEqual([
      'Bolt Rifle',
      'Chainsword',
      'Grenade Launcher',
    ])
    expect(launcher && armed(launcher.carriers)).toEqual([
      [
        'Intercessor',
        3,
        [
          ['Bolt Pistol', 3],
          ['Bolt Rifle', 3],
          ['Knives and Fists', 3],
        ],
      ],
      [
        'Intercessor Sergeant',
        1,
        [
          ['Bolt Pistol', 1],
          ['Knives and Fists', 1],
          ['Chainsword', 1],
        ],
      ],
      [
        'Intercessor',
        1,
        [
          ['Bolt Pistol', 1],
          ['Bolt Rifle', 1],
          ['Knives and Fists', 1],
          ['Grenade Launcher', 1],
        ],
      ],
    ])
  })

  it('steps the Grenade Launcher onto one more Intercessor, and off the one that holds it once the squad is at its limit', () => {
    const held: RosterPick = {
      ...swapped,
      vs: {
        ...swapped.vs!,
        options: { ...swapped.vs!.options, [intercessorSquad.wargearOption]: { [intercessorSquad.grenadeLauncher]: 1 } },
      },
    }
    const step = (pick: RosterPick) =>
      combatLoadoutSpace(loaded, { ...list, picks: [pick], pickIndex: 0 })
        ?.choices.flat()
        .find((option) => option.entry === intercessorSquad.grenadeLauncher)?.step
    expect([step(swapped), step(held)]).toEqual([1, -1])
  })

  it('offers the squad in the unit search, as it is first added to a list', () => {
    const shelf = combatUnitsFor(loaded, null).find((book) => book.catalogueId === list.catalogueId)
    const searched = shelf?.units.find((unit) => unit.id === intercessorSquad.entryId)
    expect([Boolean(searched?.vs), searched?.vs]).toEqual([true, vsFirstPickOf(loaded, list, intercessorSquad.entryId)])
  })

  it('names the alert its rule can be given, by the VS Data record its sheet prints', () => {
    expect(datasheetReminderAbilities(loaded, null, { ...list, picks: [swapped] })).toEqual([[0, [`datasheet:vs:${squadCommand}`], [1]]])
  })

  it('offers the Captain who leads it, as he is first added to a list, and not a Lieutenant whose first pick may not', () => {
    const offered = (detachmentIds: string[]) => {
      const roster = { ...list, detachmentIds }
      const picks = [{ ...swapped, vs: { ...vsFirstPickOf(loaded, roster, intercessorSquad.entryId)!, options: swapped.vs!.options } }]
      const unit = rosterCombatant(loaded, null, { ...roster, picks, pickIndex: 0 }, undefined, { attachmentChoices: true })
      return unit?.attachmentOptions.map(({ entryId, name, kind, vs }) => ({ entryId, name, kind, vs }))
    }
    const leading = (entryId: string, name: string, detachmentIds: string[] = []) => ({
      entryId,
      name,
      kind: 'leader',
      vs: vsFirstPickOf(loaded, { ...list, detachmentIds }, entryId),
    })
    // The Chaplain leads the squad only where the Gladius Task Force makes it VANGUARD.
    expect([offered([]), offered([gladiusTaskForce.detachmentId])]).toEqual([
      [leading(captainEntry, 'Captain in Gravis Armour')],
      [
        leading(captainEntry, 'Captain in Gravis Armour', [gladiusTaskForce.detachmentId]),
        leading(chaplainEntry, 'Chaplain', [gladiusTaskForce.detachmentId]),
      ],
    ])
  })
})
