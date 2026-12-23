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
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { vsRosterDefinitions } from '../shared/vsDataLegality'
import { vsProfilesIndex } from '../shared/vsDataProfiles'
import { gladiusTaskForce, intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
const squad = intercessorSquad.unit
const wargear = (name: string) => `${squad}.${name}`
const command = wargear('squad-command')
const captain = 'space-marines.captain-in-gravis-armour'
/** The saved datasheet entry the frozen maps read as the Captain. */
const captainEntry = '152d-fdb1-dfcd-2251'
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
  rules: [
    {
      kind: 'ability',
      id: command,
      aliases: [],
      name: 'Squad Command',
      summary: 'At the start of your Command phase, you gain 1CP.',
      data: {
        facts: {
          format: 'vs-data-facts',
          version: '1',
          fields: { cpGain: { timing: { at: 'phase-start', phase: 'command', turn: 'own' } } },
        },
      },
    },
  ],
  definitions: {
    unit: {
      [squad]: record('Intercessor Squad', {
        faction: spaceMarines.faction,
        coreAbilities: [],
        factionKeywords: ['ADEPTUS ASTARTES'],
        keywords: ['BATTLELINE', 'IMPERIUM', 'INFANTRY', 'TACTICUS', 'ADEPTUS ASTARTES', 'INTERCESSOR SQUAD'],
        sizes: [5, 10],
        abilities: [command],
        conditionalKeywords: [{ keywords: ['VANGUARD'], when: { detachment: gladiusTaskForce.id } }],
      }),
      [captain]: record('Captain in Gravis Armour', {
        faction: spaceMarines.faction,
        coreAbilities: [],
        factionKeywords: ['ADEPTUS ASTARTES'],
        keywords: ['CHARACTER', 'IMPERIUM', 'INFANTRY', 'GRAVIS', 'ADEPTUS ASTARTES', 'CAPTAIN'],
        sizes: [1],
      }),
      [chaplain]: record('Chaplain', {
        faction: spaceMarines.faction,
        coreAbilities: [],
        factionKeywords: ['ADEPTUS ASTARTES'],
        keywords: ['CHARACTER', 'IMPERIUM', 'INFANTRY', 'ADEPTUS ASTARTES', 'CHAPLAIN'],
        sizes: [1],
      }),
      [lieutenant]: record('Lieutenant', {
        faction: spaceMarines.faction,
        coreAbilities: [],
        factionKeywords: ['ADEPTUS ASTARTES'],
        keywords: ['CHARACTER', 'IMPERIUM', 'INFANTRY', 'TACTICUS', 'ADEPTUS ASTARTES', 'LIEUTENANT'],
        sizes: [1],
      }),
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
    'unit-profile': {
      [`${squad}.line`]: record('Intercessor Squad', {
        unit: squad,
        movement: 6,
        toughness: 4,
        save: 3,
        wounds: 2,
        leadership: 6,
        objectiveControl: 2,
      }),
    },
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
        { id: captain, name: 'Captain in Gravis Armour', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 90 }] }] },
        { id: lieutenant, name: 'Lieutenant', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 65 }] }] },
        { id: chaplain, name: 'Chaplain', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 60 }] }] },
      ],
    },
  ],
})
// VS Data's stat lines by its own unit IDs, as the release loader indexes every unit it prices.
const loaded = {
  ...vsOnlyCatalogue(released),
  vsProfiles: vsProfilesIndex(vsRosterDefinitions(released.vsRoster!), {}, null, [], () => undefined),
}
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
    expect(datasheetReminderAbilities(loaded, null, { ...list, picks: [swapped] })).toEqual([[0, [`datasheet:vs:${command}`], [1]]])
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
