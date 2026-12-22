import { describe, expect, it } from 'vitest'
import { rulesReferencedIn } from '../shared/catalogueRules'
import { contextualAbilityNamesIn } from '../shared/catalogue'
import { calculateRosterPrice } from '../shared/pricing'
import { ability, bookOf, shelfOf } from './catalogue.fixtures'
import { vsRosterData } from '../shared/vsDataLegality'
import { vsCurrentOf } from '../shared/vsCurrent'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { rosterDatasheetContext } from '../shared/rosterDatasheetContext'
import { rosterDatasheet, rosterLoadoutDatasheets } from '../shared/rosterReads'
import { vsDefinitionsOf } from '../shared/vsDataBuild'
import { keywordsOf as vsKeywordsOf } from '../core/vsDataRoster'
import { type CombatProjection, combatantSnapshot, defaultSnapshot, unitTotal } from '../shared/combatSnapshots'
import { frozenCombatants, frozenCombatIn } from '../shared/frozenCombat'
import { combatUnitTarget } from '../core/combatUnit'
import { combatRuleProfiles, combatRuleSelections, type CombatRuleEffect } from '../core/combatRules'
import type { RosterPick, VsPick } from '../core/roster'

describe('the abilities and wargear a datasheet lists', () => {
  it('finds rule definitions referenced by catalogue formatting', () => {
    const book = bookOf({
      sharedRules: [
        { id: 'feel-no-pain', name: 'Feel No Pain', description: 'Ignore lost wounds.' },
        { id: 'lethal-hits', name: 'Lethal Hits', description: 'Critical hits wound automatically.' },
      ],
    })
    expect(rulesReferencedIn(book, ['This model has **Feel No Pain 4+**, [LETHAL HITS] and ^^**VEHICLE^^**.'])).toEqual([
      { name: 'Feel No Pain', description: 'Ignore lost wounds.' },
      { name: 'Lethal Hits', description: 'Critical hits wound automatically.' },
    ])
  })
})

describe('the weapon and characteristic changes VS Data shows for a VS pick', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const icon = 'host.squad.icon'
  const allegiance = 'host.prince.allegiance'
  const craft = 'host.cadre.craft'
  const synapse = 'host.synapse'
  // An army rule of another Army Faction, which this list never holds.
  const rival = 'host.rival'
  // As VS Data's effect block states the army rule: +1 Strength in melee always for a SYNAPSE unit, which is in its own
  // Synapse Range, and only within range for any other.
  const synapseBlocks = {
    combat: {
      readings: [
        {
          choices: [{ conditions: [], effects: [{ role: 'attacker', attacks: ['melee'], characteristic: { name: 'strength', add: 1 } }] }],
          default: 1,
        },
        {
          choices: [
            {
              conditions: [{ kind: 'stated', label: 'Within Synapse Range' }],
              effects: [{ role: 'attacker', attacks: ['melee'], characteristic: { name: 'strength', add: 1 } }],
            },
          ],
          default: 0,
        },
      ],
      trees: [[{ ask: { unitHas: 'SYNAPSE' }, yes: 1, no: 2 }, { reading: 0 }, { reading: 1 }]],
      contexts: { 'own.many.known': 0, 'army.many.known': 0 },
    },
  }
  const mistshield = 'host.band.mistshield'
  const rage = 'host.spawn.rage'
  const field = 'host.jet.field'
  const vanes = 'host.blade.vanes'
  const bladeVanes = 'host.tombs.vanes'
  const ankh = 'host.lord.ankh'
  const helm = 'host.chief.helm'
  const precision = 'host.chief.precision'
  const blessed = 'host.herald.blessed'
  const wrath = 'host.chief.wrath'
  const oath = 'host.chief.oath'
  const focus = 'host.captain.focus'
  const swift = 'host.captain.swift'
  const banner = 'host.riders.banner'
  const weaponOf = (id: string, name: string, typeName: string, keywords: string, attacks = '3') => ({
    id,
    name,
    type: 'upgrade' as const,
    profiles: [
      {
        id: `${id}-profile`,
        name,
        typeName,
        characteristics: [
          { name: 'Range', typeId: 'range', $text: typeName === 'Melee Weapons' ? 'Melee' : '18"' },
          { name: 'A', typeId: 'a', $text: attacks },
          { name: 'S', typeId: 's', $text: '4' },
          { name: 'Keywords', typeId: 'keywords', $text: keywords },
        ],
      },
    ],
  })
  /** A weapon every model of its kind carries, which a built pick selects. */
  const held = (weapon: ReturnType<typeof weaponOf>) => ({
    ...weapon,
    constraints: [{ id: `${weapon.id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }],
  })
  const modelOf = (id: string, name: string, weapons: ReturnType<typeof weaponOf>[], keywords: string[] = []) => ({
    id,
    name,
    type: 'model' as const,
    constraints: [{ id: `${id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }],
    categoryLinks: keywords.map((keyword) => ({ id: `${id}-${keyword}`, targetId: `keyword-${keyword}`, name: keyword })),
    profiles: [{ id: `${id}-line`, name, typeName: 'Unit', characteristics: [{ name: 'T', typeId: 't', $text: '5' }] }],
    selectionEntries: weapons,
  })
  const book = bookOf({
    categoryEntries: ['character', 'battlesuit'].map((keyword) => ({ id: `keyword-${keyword}`, name: keyword })),
    sharedSelectionEntries: [
      {
        id: 'detachment',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'cadre', name: 'Prototype Cadre', type: 'upgrade' }] },
        ],
      },
    ],
    selectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntries: [
          modelOf('marine', 'Marine', [weaponOf('boltgun', 'Boltgun', 'Ranged Weapons', 'Rapid Fire 1')]),
          modelOf('sorcerer', 'Sorcerer', [weaponOf('pistol', 'Pistol', 'Ranged Weapons', 'Pistol')], ['character']),
        ],
      },
      {
        id: 'prince',
        name: 'Prince',
        type: 'unit',
        selectionEntries: [
          modelOf('prince-model', 'Prince', [
            weaponOf('blades', '➤ Hellforged blades - strike', 'Melee Weapons', ''),
            weaponOf('cannon', 'Cannon', 'Ranged Weapons', ''),
          ]),
        ],
      },
      {
        id: 'suit',
        name: 'Suit',
        type: 'unit',
        categoryLinks: [{ id: 'suit-battlesuit', targetId: 'keyword-battlesuit', name: 'battlesuit' }],
        selectionEntries: [modelOf('suit-model', 'Suit', [weaponOf('burst', 'Burst cannon', 'Ranged Weapons', '')])],
      },
      {
        id: 'tyrant',
        name: 'Tyrant',
        type: 'unit',
        categoryLinks: [{ id: 'tyrant-synapse', targetId: 'keyword-synapse', name: 'synapse' }],
        selectionEntries: [modelOf('tyrant-model', 'Tyrant', [weaponOf('talons', 'Talons', 'Melee Weapons', '')])],
      },
      {
        id: 'stranger',
        name: 'Stranger',
        type: 'unit',
        categoryLinks: [{ id: 'stranger-synapse', targetId: 'keyword-synapse', name: 'synapse' }],
        selectionEntries: [modelOf('stranger-model', 'Stranger', [weaponOf('stranger-talons', 'Talons', 'Melee Weapons', '')])],
      },
      {
        id: 'hive',
        name: 'Hive',
        type: 'unit',
        categoryLinks: [{ id: 'hive-synapse', targetId: 'keyword-synapse', name: 'synapse' }],
        selectionEntries: [modelOf('hive-model', 'Hive', [weaponOf('hive-talons', 'Talons', 'Melee Weapons', '')])],
      },
      {
        id: 'guard',
        name: 'Guard',
        type: 'unit',
        selectionEntries: [
          modelOf('guard-model', 'Guard', [held(weaponOf('guard-rifle', 'Guard rifle', 'Ranged Weapons', 'Sustained Hits 2'))]),
        ],
      },
      {
        // A leader the catalogue builds, as a saved list still fields some, whose save reaches the unit it is attached to.
        id: 'warden',
        name: 'Warden',
        type: 'unit',
        modifiers: [{ type: 'set' as const, field: 'insv', value: '4+', affects: 'self.entries.group.recursive.profiles.Unit' }],
        selectionEntries: [modelOf('warden-model', 'Warden', [])],
      },
      {
        id: 'riders',
        name: 'Riders',
        type: 'unit',
        profiles: [{ id: 'riders-line', name: 'Riders', typeName: 'Unit', characteristics: [{ name: 'OC', typeId: 'oc', $text: '2' }] }],
      },
      {
        id: 'mob',
        name: 'Mob',
        type: 'unit',
        profiles: [{ id: 'mob-line', name: 'Mob', typeName: 'Unit', characteristics: [{ name: 'InSv', typeId: 'insv', $text: '5+' }] }],
      },
      {
        id: 'herald',
        name: 'Herald',
        type: 'unit',
        profiles: [
          { id: 'herald-line', name: 'Herald', typeName: 'Unit', characteristics: [{ name: 'InSv', typeId: 'insv', $text: '5+' }] },
        ],
      },
      {
        id: 'chief',
        name: 'Chief',
        type: 'unit',
        selectionEntries: [modelOf('chief-model', 'Chief', [held(weaponOf('chief-sword', 'Chief sword', 'Melee Weapons', ''))])],
      },
      {
        id: 'captain',
        name: 'Captain',
        type: 'unit',
        // The catalogue prints the rule, as a Deathwing Strikemaster's Tactical Precision, which VS Data's record reads.
        profiles: [ability('captain-focus', 'Battle Focus'), ability('captain-swift', 'Swift Assault')],
        selectionEntries: [modelOf('captain-model', 'Captain', [held(weaponOf('captain-sword', 'Captain sword', 'Melee Weapons', ''))])],
      },
      {
        id: 'tombs',
        name: 'Tombs',
        type: 'unit',
        profiles: [
          {
            id: 'tombs-line',
            name: 'Tomb Blade',
            typeName: 'Unit',
            characteristics: [
              { name: 'M', typeId: 'm', $text: '12"' },
              { name: 'Sv', typeId: 'sv', $text: '4+' },
            ],
          },
        ],
      },
      {
        id: 'lord',
        name: 'Lord',
        type: 'unit',
        selectionEntries: [
          modelOf('lord-model', 'Lord', [
            weaponOf('lord-blade', 'Lord blade', 'Melee Weapons', '', '4'),
            // A weapon the lord could take in place of its blade, which the pick does not hold.
            weaponOf('lord-scythe', 'Scythe', 'Melee Weapons', '', '3'),
          ]),
        ],
      },
      {
        id: 'blade',
        name: 'Blade',
        type: 'unit',
        profiles: [{ id: 'blade-line', name: 'Blade', typeName: 'Unit', characteristics: [{ name: 'Sv', typeId: 'sv', $text: '4+' }] }],
      },
      {
        id: 'jet',
        name: 'Jet',
        type: 'unit',
        profiles: [
          {
            id: 'jet-line',
            name: 'Jet',
            typeName: 'Unit',
            characteristics: [
              { name: 'T', typeId: 't', $text: '9' },
              { name: 'InSv', typeId: 'insv', $text: '6+' },
            ],
          },
        ],
      },
      {
        id: 'spawn',
        name: 'Spawn',
        type: 'unit',
        selectionEntries: [
          modelOf('spawn-model', 'Spawn', [
            weaponOf('mutations', 'Hideous mutations', 'Melee Weapons', '', 'D6+4'),
            weaponOf('maws', 'Gaping maws', 'Melee Weapons', '', '2D6'),
            weaponOf('barbs', 'Barbs', 'Melee Weapons', 'Sustained Hits 1', '2'),
          ]),
        ],
      },
      {
        id: 'band',
        name: 'Band',
        type: 'unit',
        // One line the catalogue prints for every model, as the Corsair Voidreavers'.
        profiles: [{ id: 'band-line', name: 'Band', typeName: 'Unit', characteristics: [{ name: 'T', typeId: 't', $text: '3' }] }],
        selectionEntries: [
          { id: 'reaver', name: 'Reaver', type: 'model' as const },
          { id: 'felarch', name: 'Felarch', type: 'model' as const },
        ],
      },
    ],
  })
  const loaded = {
    ...book,
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', { armyRules: [synapse, rival] }), stranger: record('Stranger', {}) },
            detachment: { 'host.cadre': record('Prototype Cadre', { faction: 'host', rules: [craft] }) },
            allegiance: { 'host.khorne': record('Khorne', {}), 'host.nurgle': record('Nurgle', {}) },
            unit: {
              'host.squad': record('Squad', { faction: 'host', keywords: [], sizes: [5] }),
              'host.prince': record('Prince', { faction: 'host', keywords: [], sizes: [1], abilities: [allegiance] }),
              'host.suit': record('Suit', { faction: 'host', keywords: ['BATTLESUIT'], sizes: [1] }),
              // A SYNAPSE unit prints Synapse as its army's rule, which VS Data files apart from its own abilities.
              'host.tyrant': record('Tyrant', { faction: 'host', keywords: ['SYNAPSE'], sizes: [1], armyRules: [synapse] }),
              // A SYNAPSE ally, filed under a faction the book does not own, and one holding Synapse as its own ability.
              'host.stranger': record('Stranger', { faction: 'stranger', keywords: ['SYNAPSE'], sizes: [1] }),
              'host.hive': record('Hive', { faction: 'host', keywords: ['SYNAPSE'], sizes: [1], abilities: [synapse] }),
              'host.band': record('Band', { faction: 'host', keywords: [], sizes: [5] }),
              // A Guard sworn to Khorne is a CHARACTER, as an allegiance makes a unit one.
              'host.guard': record('Guard', {
                faction: 'host',
                keywords: [],
                sizes: [5],
                conditionalKeywords: [{ keywords: ['CHARACTER'], when: { allegiance: 'host.khorne' } }],
                allegiances: [{ choices: ['host.khorne'] }],
              }),
              'host.mob': record('Mob', { faction: 'host', keywords: [], sizes: [5] }),
              'host.riders': record('Riders', { faction: 'host', keywords: [], sizes: [3], abilities: [banner] }),
              'host.herald': record('Herald', { faction: 'host', keywords: ['CHARACTER'], sizes: [1], abilities: [blessed] }),
              'host.chief': record('Chief', { faction: 'host', keywords: ['CHARACTER'], sizes: [1], abilities: [helm, precision, oath] }),
              'host.captain': record('Captain', { faction: 'host', keywords: ['CHARACTER'], sizes: [1], abilities: [focus, swift] }),
              'host.tombs': record('Blades', { faction: 'host', keywords: [], sizes: [3] }),
              'host.lord': record('Lord', { faction: 'host', keywords: [], sizes: [1] }),
              'host.blade': record('Blade', { faction: 'host', keywords: [], sizes: [1] }),
              'host.jet': record('Jet', { faction: 'host', keywords: [], sizes: [1] }),
              'host.spawn': record('Spawn', { faction: 'host', keywords: [], sizes: [1], abilities: [rage] }),
            },
            model: {
              'host.squad.marine': record('Marine', { unit: 'host.squad', min: 4, max: 4, wargear: { 'host.squad.boltgun': 1 } }),
              'host.squad.sorcerer': record('Sorcerer', { unit: 'host.squad', min: 1, max: 1, wargear: { 'host.squad.pistol': 1 } }),
              'host.prince.prince': record('Prince', { unit: 'host.prince', min: 1, max: 1, wargear: {} }),
              'host.suit.suit': record('Suit', { unit: 'host.suit', min: 1, max: 1, wargear: {} }),
              'host.tyrant.tyrant': record('Tyrant', { unit: 'host.tyrant', min: 1, max: 1, wargear: {} }),
              'host.stranger.stranger': record('Stranger', { unit: 'host.stranger', min: 1, max: 1, wargear: {} }),
              'host.hive.hive': record('Hive', { unit: 'host.hive', min: 1, max: 1, wargear: {} }),
              'host.guard.guard': record('Guard', { unit: 'host.guard', min: 5, max: 5, wargear: { 'host.guard.rifle': 1 } }),
              'host.mob.mob': record('Mob', { unit: 'host.mob', min: 5, max: 5, wargear: {} }),
              'host.riders.rider': record('Rider', { unit: 'host.riders', min: 2, max: 2, wargear: {} }),
              'host.riders.ancient': record('Ancient', { unit: 'host.riders', min: 1, max: 1, wargear: {}, keywords: ['ANCIENT'] }),
              'host.herald.herald': record('Herald', { unit: 'host.herald', min: 1, max: 1, wargear: {}, keywords: ['DEMAGOGUE'] }),
              'host.captain.captain': record('Captain', { unit: 'host.captain', min: 1, max: 1, wargear: { 'host.captain.sword': 1 } }),
              'host.chief.chief': record('Chief', {
                unit: 'host.chief',
                min: 1,
                max: 1,
                wargear: { 'host.chief.sword': 1, 'host.chief.banner': 1 },
              }),
              'host.tombs.blade': record('Tomb Blade', { unit: 'host.tombs', min: 3, max: 3, wargear: {} }),
              'host.lord.lord': record('Lord', { unit: 'host.lord', min: 1, max: 1, wargear: {} }),
              'host.blade.blade': record('Blade', { unit: 'host.blade', min: 1, max: 1, wargear: { [vanes]: 1 } }),
              'host.jet.jet': record('Jet', { unit: 'host.jet', min: 1, max: 1, wargear: { [field]: 1 } }),
              'host.spawn.spawn': record('Spawn', { unit: 'host.spawn', min: 1, max: 1, wargear: {} }),
              'host.band.reaver': record('Reaver', { unit: 'host.band', min: 4, max: 4, wargear: {} }),
              'host.band.felarch': record('Felarch', { unit: 'host.band', min: 1, max: 1, wargear: { [mistshield]: 1 } }),
            },
            wargear: {
              'host.squad.boltgun': record('Boltgun', {}),
              'host.squad.pistol': record('Pistol', {}),
              [icon]: record('Icon', { rules: [icon] }),
              [mistshield]: record('Mistshield', { rules: [mistshield] }),
              [field]: record('Force Field', { rules: [field] }),
              'host.guard.rifle': record('Guard rifle', {}),
              'host.chief.sword': record('Chief sword', {}),
              'host.captain.sword': record('Captain sword', {}),
              // A banner whose rule the catalogue prints no profile for, which the sheet adds as the chief's.
              'host.chief.banner': record('Banner', { rules: [wrath] }),
              [vanes]: record('Shieldvanes', { rules: [vanes] }),
              [bladeVanes]: record('Shieldvanes', { rules: [bladeVanes] }),
            },
            'roster-option': {
              'host.tombs.vanes-option': record('Shieldvanes', {
                unit: 'host.tombs',
                carrier: 'host.tombs.blade',
                choices: [bladeVanes],
                choose: { min: 0, max: 3 },
                per: 'unit',
              }),
              'host.squad.icon-option': record('Icon', {
                unit: 'host.squad',
                carrier: 'host.squad.marine',
                choices: [icon],
                choose: { min: 0, max: 1 },
                per: 'unit',
              }),
            },
          },
        },
        {
          books: { cat: 'host' },
          detachments: { cadre: 'host.cadre' },
          units: {
            squad: 'host.squad',
            prince: 'host.prince',
            suit: 'host.suit',
            tyrant: 'host.tyrant',
            stranger: 'host.stranger',
            hive: 'host.hive',
            band: 'host.band',
            spawn: 'host.spawn',
            jet: 'host.jet',
            blade: 'host.blade',
            tombs: 'host.tombs',
            guard: 'host.guard',
            chief: 'host.chief',
            captain: 'host.captain',
            mob: 'host.mob',
            herald: 'host.herald',
            lord: 'host.lord',
            riders: 'host.riders',
          },
          enhancements: {},
        },
        null,
        // Every datasheet is VS Data's, so a pick of one builds as VS Data fields it.
        () => 'Unit',
      ),
      facts: {
        // A save VS Data's combat reading gives the shield's bearer alone.
        [`ability:${mistshield}`]: {
          invulnerableSave: '4+',
          combat: {
            judging: { target: null },
            readings: {},
            leaves: [
              {
                compiled: {
                  choices: [
                    { label: 'Active', effects: [{ role: 'defender', phases: ['ranged', 'melee'], invulnerable: 4, bearerOnly: true }] },
                  ],
                  defaultChoice: 1,
                },
                legacy: [],
                legacyDefault: 0,
                roles: ['defender'],
              },
            ],
          },
        },
        [`ability:${field}`]: { invulnerableSave: '5+' },
        // As VS Data's effect blocks state them: a leader's save reaching the unit it leads, and a weapon ability it gives it.
        [`ability:${helm}`]: textFactsOfVsData({
          invulnerableSave: { roll: 4 },
          combat: {
            applies: { reachesAttached: true },
            readings: [
              {
                choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4 }] }],
                default: 1,
                roles: ['defender'],
              },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.many.known': 0, 'leading.many.known': 0 },
          },
        }),
        // As VS Data states a Deathwing Strikemaster's Tactical Precision: a weapon ability its unit gains while it leads.
        [`ability:${focus}`]: textFactsOfVsData({
          weaponAbilities: [{ ability: 'LETHAL HITS', attacks: ['ranged', 'melee'], to: 'led-unit' }],
          combat: {
            applies: { leading: true, reachesAttached: true },
            readings: [
              {
                choices: [
                  {
                    conditions: [{ kind: 'leading' }],
                    effects: [{ role: 'attacker', attacks: ['ranged', 'melee'], weaponAbility: 'LETHAL HITS' }],
                  },
                ],
                default: 0,
                roles: ['attacker'],
              },
              {
                choices: [{ conditions: [], effects: [{ role: 'attacker', attacks: ['ranged', 'melee'], weaponAbility: 'LETHAL HITS' }] }],
                default: 1,
                roles: ['attacker'],
              },
            ],
            trees: [[{ reading: 0 }], [{ reading: 1 }]],
            contexts: { 'own.one.known': 0, 'own.many.known': 0, 'leading.one.known': 1, 'leading.many.known': 1 },
          },
        }),
        // As VS Data states a Chaos Lord on Bike's Swift Assault: Assault changes no roll, so only the reading a datasheet
        // shows carries it, and the readings combat applies give nothing.
        [`ability:${swift}`]: textFactsOfVsData({
          weaponAbilities: [{ ability: 'ASSAULT', attacks: ['ranged'], to: 'led-unit' }],
          combat: {
            applies: { leading: true, reachesAttached: true },
            readings: [
              {
                choices: [],
                default: 0,
                roles: ['attacker'],
                shown: {
                  choices: [
                    {
                      conditions: [{ kind: 'leading' }],
                      effects: [{ role: 'attacker', attacks: ['ranged'], weaponAbility: 'ASSAULT' }],
                    },
                  ],
                  default: 0,
                },
              },
              {
                choices: [],
                default: 0,
                roles: ['attacker'],
                shown: {
                  choices: [{ conditions: [], effects: [{ role: 'attacker', attacks: ['ranged'], weaponAbility: 'ASSAULT' }] }],
                  default: 1,
                },
              },
            ],
            trees: [[{ reading: 0 }], [{ reading: 1 }]],
            contexts: { 'own.one.known': 0, 'own.many.known': 0, 'leading.one.known': 1, 'leading.many.known': 1 },
          },
        }),
        // A rule that asks whether every model of the unit is a CHARACTER, as a leader's own may.
        [`ability:${oath}`]: textFactsOfVsData({
          combat: {
            applies: { reachesAttached: true },
            readings: [
              {
                choices: [{ conditions: [], effects: [{ role: 'attacker', attacks: ['ranged', 'melee'], weaponAbility: 'PRECISION' }] }],
                default: 1,
              },
              { choices: [], default: 0 },
            ],
            trees: [[{ ask: { everyModelHas: 'CHARACTER' }, yes: 1, no: 2 }, { reading: 0 }, { reading: 1 }]],
            contexts: { 'own.one.known': 0, 'own.many.known': 0, 'leading.one.known': 0, 'leading.many.known': 0 },
          },
        }),
        // A unit's own banner, which raises its Objective Control outright and another unit's only where it holds an ANCIENT.
        [`ability:${banner}`]: textFactsOfVsData({
          combat: {
            applies: { reachesAttached: true },
            readings: [
              {
                choices: [],
                default: 0,
                roles: ['defender'],
                shown: {
                  choices: [
                    {
                      conditions: [],
                      effects: [{ role: 'defender', attacks: ['ranged', 'melee'], unitStat: { kind: 'objective-control', add: 1 } }],
                    },
                  ],
                  default: 1,
                },
              },
              { choices: [], default: 0 },
            ],
            trees: [[{ reading: 0 }], [{ ask: { unitHas: 'ANCIENT' }, yes: 1, no: 2 }, { reading: 0 }, { reading: 1 }]],
            contexts: { 'own.many.known': 0, 'leading.many.known': 1, 'army.many.known': 1 },
          },
        }),
        [`ability:${wrath}`]: textFactsOfVsData({
          combat: {
            applies: { reachesAttached: true },
            readings: [
              {
                choices: [
                  {
                    conditions: [],
                    effects: [{ role: 'attacker', attacks: ['ranged', 'melee'], characteristic: { name: 'attacks', add: 1 } }],
                  },
                ],
                default: 1,
                roles: ['attacker'],
              },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.one.known': 0, 'own.many.known': 0, 'leading.one.known': 0, 'leading.many.known': 0 },
          },
        }),
        // As VS Data states a save a leader and the unit it leads hold only while it leads, which no save block types.
        [`ability:${blessed}`]: textFactsOfVsData({
          invulnerableSave: { roll: 4, conditional: true },
          combat: {
            applies: { leading: true, reachesAttached: true },
            readings: [
              {
                choices: [
                  { conditions: [{ kind: 'leading' }], effects: [{ role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4 }] },
                ],
                default: 0,
                roles: ['defender'],
              },
              {
                choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4 }] }],
                default: 1,
                roles: ['defender'],
              },
              { choices: [], default: 0 },
            ],
            // Asked of the unit, which a model of the herald's answers, as a Dark Commune's Cult Demagogue does.
            trees: [
              [{ ask: { unitHas: 'DEMAGOGUE' }, yes: 1, no: 2 }, { reading: 0 }, { reading: 2 }],
              [{ ask: { unitHas: 'DEMAGOGUE' }, yes: 1, no: 2 }, { reading: 1 }, { reading: 2 }],
            ],
            contexts: { 'own.many.known': 0, 'leading.many.known': 1 },
          },
        }),
        [`ability:${precision}`]: textFactsOfVsData({
          combat: {
            applies: { reachesAttached: true },
            readings: [
              {
                choices: [
                  {
                    conditions: [],
                    effects: [
                      {
                        role: 'attacker',
                        attacks: ['ranged', 'melee'],
                        weaponAbility: 'LETHAL HITS',
                        excludedTargetKeywords: ['MONSTER', 'VEHICLE'],
                      },
                      { role: 'attacker', attacks: ['ranged', 'melee'], weaponAbility: 'SUSTAINED HITS 1' },
                    ],
                  },
                ],
                default: 1,
                roles: ['attacker'],
              },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.one.known': 0, 'own.many.known': 0, 'leading.one.known': 0, 'leading.many.known': 0 },
          },
        }),
        // As VS Data's effect blocks state them: what only the bearer of each gains.
        [`ability:${bladeVanes}`]: textFactsOfVsData({
          combat: {
            readings: [
              {
                choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged', 'melee'], bearerOnly: true, save: 3 }] }],
                default: 1,
                shown: {
                  choices: [
                    {
                      conditions: [],
                      effects: [
                        { role: 'defender', attacks: ['ranged', 'melee'], bearerOnly: true, save: 3 },
                        { role: 'defender', attacks: ['ranged', 'melee'], bearerOnly: true, unitStat: { kind: 'movement', set: 8 } },
                      ],
                    },
                  ],
                  default: 1,
                },
              },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.many.known': 0 },
          },
        }),
        [`ability:${ankh}`]: textFactsOfVsData({
          combat: {
            readings: [
              {
                choices: [
                  {
                    conditions: [],
                    effects: [{ role: 'attacker', attacks: ['melee'], bearerOnly: true, characteristic: { name: 'attacks', add: 2 } }],
                  },
                ],
                default: 1,
              },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.many.known': 0 },
          },
        }),
        // As VS Data's effect blocks state it: a Save the rule always sets on its own unit.
        [`ability:${vanes}`]: textFactsOfVsData({
          combat: {
            readings: [
              { choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged', 'melee'], save: 3 }] }], default: 1 },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.many.known': 0 },
          },
        }),
        [`ability:${rage}`]: {
          weaponChanges: [
            { scope: 'own', profileTypes: ['Melee Weapons'], characteristic: { kind: 'attacks', add: 1 } },
            // A weaker then a stronger Sustained Hits, which leaves the stronger alone whatever the weapon prints.
            { scope: 'own', profileTypes: ['Melee Weapons'], keyword: 'Sustained Hits 1', weapon: 'barbs' },
            { scope: 'own', profileTypes: ['Melee Weapons'], keyword: 'Sustained Hits 2', weapon: 'barbs' },
          ],
        },
        [`ability:${icon}`]: {
          weaponChanges: [
            { scope: 'own', excludedModelKeywords: ['CHARACTER'], profileTypes: ['Ranged Weapons'], keyword: 'Ignores Cover' },
          ],
        },
        [`ability:${allegiance}`]: {
          weaponChanges: [
            {
              scope: 'own',
              option: 'KHORNE',
              bearerOnly: true,
              profileTypes: ['Melee Weapons'],
              characteristic: { kind: 'strength', add: 2 },
              weapon: 'hellforged blades',
            },
          ],
          statChanges: [{ scope: 'own', option: 'NURGLE', bearerOnly: true, kind: 'toughness', add: 1, inCombat: true }],
        },
        [`ability:${synapse}`]: textFactsOfVsData(synapseBlocks),
        [`ability:${rival}`]: textFactsOfVsData({ ...synapseBlocks, armyFaction: 'STRANGERS' }),
        [`ability:${craft}`]: {
          weaponChanges: [
            {
              scope: 'army',
              profileTypes: ['Ranged Weapons'],
              characteristic: { kind: 'range', add: 6 },
              units: [{ has: ['BATTLESUIT'], lacks: [] }],
            },
          ],
        },
      },
      abilities: {
        records: { byId: { 'captain-focus': `ability:${focus}`, 'captain-swift': `ability:${swift}` }, bySheet: {} },
        names: {
          [icon]: 'Icon of Flame',
          [allegiance]: 'Daemonic Allegiance',
          [craft]: 'Superior Craftsmanship',
          [synapse]: 'Synapse',
          [rival]: 'Rival Swarm',
          [mistshield]: 'Mistshield',
          [rage]: 'Relentless Rage',
          [field]: 'Force Field',
          [vanes]: 'Shieldvanes',
          [bladeVanes]: 'Shieldvanes',
          [ankh]: 'Destroyer Ankh',
          [helm]: 'Lion Helm',
          [precision]: 'Tactical Precision',
          [focus]: 'Battle Focus',
          [swift]: 'Swift Assault',
          [blessed]: 'Blessed by the Plague God',
          [wrath]: 'Crusade of Wrath',
          [oath]: 'Oath',
          [banner]: 'Rally Banner',
        },
      },
    },
    // VS Data's one line for every model of the band, which prints no save.
    vsProfiles: {
      units: { band: 'host.band', jet: 'host.jet', mob: 'host.mob', herald: 'host.herald' },
      lines: {
        'host.band': { models: [], unit: [{ id: 'host.band.line', name: 'Band', values: { toughness: '3' }, saves: [] }], weapons: [] },
        'host.jet': {
          models: [],
          unit: [{ id: 'host.jet.line', name: 'Jet', values: { toughness: '9' }, saves: [{ roll: 6 }] }],
          weapons: [],
        },
        'host.mob': { models: [], unit: [{ id: 'host.mob.line', name: 'Mob', values: {}, saves: [{ roll: 5 }] }], weapons: [] },
        'host.herald': { models: [], unit: [{ id: 'host.herald.line', name: 'Herald', values: {}, saves: [{ roll: 5 }] }], weapons: [] },
      },
    },
  } as typeof book

  type List = { catalogueId: string; detachmentIds: string[]; picks: RosterPick[] }
  const led: List = {
    catalogueId: 'cat',
    detachmentIds: [],
    picks: [
      { entryId: 'guard', vs: { models: { 'host.guard.guard': 5 }, options: {} } },
      { entryId: 'chief', vs: { models: { 'host.chief.chief': 1 }, options: {} }, attachedTo: 0 },
    ],
  }

  // #3516: the simulator gives a leader and the unit it leads the weapon ability its rule brings from the rule's combat
  // reading, so switching the rule off takes it from both, where the sheet it fields once printed it whatever the toggle.
  it('takes the weapon ability a leader brings the unit it leads from them when its rule is switched off', () => {
    const commanded: List = {
      catalogueId: 'cat',
      detachmentIds: [],
      picks: [led.picks[0]!, { entryId: 'captain', vs: { models: { 'host.captain.captain': 1 }, options: {} }, attachedTo: 0 }],
    }
    const projection = rosterCombatant(loaded, null, { ...commanded, pickIndex: 0 })!
    const rules = [...projection.rules, ...projection.companions.flatMap((member) => member.rules)]
    const off = Object.fromEntries(rules.filter((rule) => rule.name === 'Battle Focus').map((rule) => [rule.id, 0]))
    // Whether each member's weapons hit with Lethal Hits as the simulator fields them under these choices.
    const lethal = (choices: Record<string, number>) => {
      const snapshot = combatantSnapshot(projection, combatRuleSelections(rules, choices))
      return [snapshot, ...(snapshot.companions ?? [])].map((member) =>
        combatRuleProfiles(member.sheet, member.rules ?? [], 'attacker').profiles.some((profile) =>
          profile.values.some((value) => value.name === 'Keywords' && /\blethal hits\b/i.test(value.value)),
        ),
      )
    }
    expect({ switched: Object.keys(off).length > 0, on: lethal({}), off: lethal(off) }).toEqual({
      switched: true,
      on: [true, true],
      off: [false, false],
    })
  })

  // A weapon ability that changes no roll, as Swift Assault's Assault, rides only in the reading a datasheet shows, which
  // combat leaves out, so the sheet the simulator fields keeps it while the rule is on.
  it('keeps a weapon ability that changes no roll on the unit a leader leads', () => {
    const commanded: List = {
      catalogueId: 'cat',
      detachmentIds: [],
      picks: [led.picks[0]!, { entryId: 'captain', vs: { models: { 'host.captain.captain': 1 }, options: {} }, attachedTo: 0 }],
    }
    const projection = rosterCombatant(loaded, null, { ...commanded, pickIndex: 0 })!
    const rules = [...projection.rules, ...projection.companions.flatMap((member) => member.rules)]
    const snapshot = combatantSnapshot(projection, combatRuleSelections(rules, {}))
    // The guard rifle is the unit's one weapon.
    const assault = combatRuleProfiles(snapshot.sheet, snapshot.rules ?? [], 'attacker').profiles.some((profile) =>
      profile.values.some((value) => value.name === 'Keywords' && /\bassault\b/i.test(value.value)),
    )
    expect(assault).toBe(true)
  })
})

describe('the stat lines a VS pick’s carried wargear changes for some of a line’s models', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const drone = 'host.team.shield-drone'
  const halo = 'host.team.iron-halo'
  const shelfWith = (line: string, rename?: string, facts: Record<string, unknown> = {}, printed = false) => ({
    ...bookOf({
      selectionEntries: [
        {
          id: 'team',
          name: 'Team',
          type: 'unit',
          selectionEntries: [
            ...(rename
              ? [
                  {
                    id: 'rank-entry',
                    name: 'Rank',
                    type: 'upgrade' as const,
                    modifiers: [{ type: 'set' as const, value: rename, field: 'name', scope: 'parent', affects: 'self.profiles.Unit' }],
                  },
                ]
              : []),
            ...(printed
              ? [
                  {
                    id: 'drone-entry',
                    name: 'Shield Drone bearer',
                    type: 'model' as const,
                    profiles: [
                      {
                        id: 'drone-line',
                        name: 'Shield Drone bearer',
                        typeName: 'Unit',
                        characteristics: [{ name: 'W', typeId: 'w', $text: '5' }],
                      },
                    ],
                  },
                ]
              : []),
          ],
          profiles: [{ id: 'team-line', name: line, typeName: 'Unit', characteristics: [{ name: 'W', typeId: 'w', $text: '4' }] }],
        },
      ],
    }),
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            unit: { 'host.team': record('Team', { faction: 'host', keywords: ['INFANTRY'], sizes: [2] }) },
            model: { 'host.team.shasui': record('Shas’ui', { unit: 'host.team', min: 2, max: 2, wargear: { [halo]: 1 } }) },
            wargear: { [drone]: record('Shield Drone', { rules: [drone] }), [halo]: record('Iron Halo', { rules: [halo] }) },
            'roster-option': {
              'host.team.drones': record('Drones', {
                unit: 'host.team',
                carrier: 'host.team.shasui',
                choices: [drone],
                choose: { min: 0, max: 1 },
                per: 'unit',
              }),
            },
          },
        },
        { books: { cat: 'host' }, detachments: {}, units: { team: 'host.team' }, enhancements: {} },
        null,
        () => 'Team',
      ),
      facts: {
        [`ability:${drone}`]: { characteristics: [{ kind: 'wounds' as const, add: 1, bearerOnly: true as const }] },
        ...facts,
      },
      abilities: { records: { byId: {}, bySheet: {} }, names: { [drone]: 'Shield Drone', [halo]: 'Iron Halo' } },
      shell: { team: { 'host.team.drones': { [drone]: [['team/drones', 'drone-entry'] as [string, string]] } } },
    },
  })

  describe('a drone bearer defending on VS Data’s lines', () => {
    const withVsLines = (shelf: ReturnType<typeof shelfWith>) => ({
      ...shelf,
      vsProfiles: {
        units: { team: 'host.team' },
        lines: {
          'host.team': {
            models: [],
            unit: [{ id: 'host.team.shasui', name: 'Shas’ui', values: { toughness: '5', save: '3+', wounds: '4' }, saves: [] }],
            weapons: [],
          },
        },
      },
    })
    const fielded = () =>
      rosterCombatant(withVsLines(shelfWith('Shas’ui')), null, {
        catalogueId: 'cat',
        detachmentIds: [],
        picks: [{ entryId: 'team', vs: { models: {}, options: { 'host.team.drones': { [drone]: 1 } } } }],
        pickIndex: 0,
      })!

    it('counts the wounds its sheet prints, as roster comparisons read them', () =>
      expect(unitTotal(defaultSnapshot(fielded()), 'wounds')).toBe(9))

    it('defends its bearer on a line of its own', () =>
      expect(
        combatUnitTarget(defaultSnapshot(fielded()), 'ranged').target?.groups.map(({ models, wounds }) => ({ models, wounds })),
      ).toEqual([
        { models: 1, wounds: 4 },
        { models: 1, wounds: 5 },
      ]))
  })
})

describe('the invulnerable saves a VS pick’s list gives it on its builder sheet', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const synaptoprescience = 'host.swarm.synaptoprescience'
  const shield = 'host.pack.scattershield'
  const [leader, rider, hound] = ['host.pack.leader', 'host.pack.rider', 'host.pack.hound']
  const book = bookOf({
    selectionEntries: [
      { id: 'prime', name: 'Prime', type: 'unit' },
      { id: 'pack', name: 'Pack', type: 'unit' },
    ],
  })
  const held = {
    ...book,
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            detachment: { 'host.swarm': record('Swarm', { faction: 'host' }) },
            unit: {
              'host.prime': record('Prime', { faction: 'host', keywords: ['MONSTER'], sizes: [1] }),
              'host.pack': record('Pack', { faction: 'host', keywords: ['MOUNTED'], sizes: [4] }),
            },
            model: {
              'host.prime.prime': record('Prime', { unit: 'host.prime', min: 1, max: 1, wargear: {} }),
              // The Riders and the Hound carry the shield; their Pack Leader doesn't.
              [leader]: record('Pack Leader', { unit: 'host.pack', min: 1, max: 1, wargear: {} }),
              [rider]: record('Rider', { unit: 'host.pack', min: 2, max: 2, wargear: { [shield]: 1 } }),
              [hound]: record('Hound', { unit: 'host.pack', min: 1, max: 1, wargear: { [shield]: 1 } }),
            },
            wargear: { [shield]: record('Scattershield', { rules: [shield] }) },
            enhancement: {
              [synaptoprescience]: record('Synaptoprescience', {
                detachment: 'host.swarm',
                type: 'model',
                eligibility: { anyOf: [{ keywords: ['MONSTER'] }] },
              }),
            },
          },
        },
        {
          books: { cat: 'host' },
          detachments: { swarm: 'host.swarm' },
          units: { prime: 'host.prime', pack: 'host.pack' },
          enhancements: {},
        },
        null,
        (entryId) => (entryId === 'prime' ? 'Prime' : entryId === 'pack' ? 'Pack' : undefined),
      ),
      facts: {
        // As VS Data's effect blocks state it: a 4+ invulnerable save its bearer's unit always has.
        [`ability:${synaptoprescience}`]: textFactsOfVsData({
          invulnerableSave: { roll: 4 },
          combat: {
            readings: [
              {
                choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4 }] }],
                default: 1,
                roles: ['defender'],
              },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.one.known': 0, 'own.many.known': 0 },
          },
        }),
        // A save VS Data's combat reading gives the models bearing the shield alone.
        [`ability:${shield}`]: {
          invulnerableSave: '4+',
          combat: {
            judging: { target: null },
            readings: {},
            leaves: [
              {
                compiled: {
                  choices: [
                    { label: 'Active', effects: [{ role: 'defender', phases: ['ranged', 'melee'], invulnerable: 4, bearerOnly: true }] },
                  ],
                  defaultChoice: 1,
                },
                legacy: [],
                legacyDefault: 0,
                roles: ['defender'],
              },
            ],
          },
        },
      },
      abilities: {
        records: { byId: {}, bySheet: {} },
        names: { [synaptoprescience]: 'Synaptoprescience', [shield]: 'Scattershield' },
      },
    },
    // VS Data's stat lines, which print no save: the Prime's one line, and the Pack's line its Pack Leader shares with the
    // Riders, named for them, beside the Hound's own.
    vsProfiles: {
      units: { prime: 'host.prime', pack: 'host.pack' },
      lines: {
        'host.prime': { models: [], unit: [{ id: 'host.prime.line', name: 'Prime', values: { toughness: '10' }, saves: [] }], weapons: [] },
        'host.pack': {
          models: [],
          unit: [
            {
              id: 'host.pack.rider-line',
              name: 'Rider',
              models: ['Pack Leader', 'Rider'],
              modelIds: [leader, rider],
              values: { toughness: '5' },
              saves: [],
            },
            { id: 'host.pack.hound-line', name: 'Hound', models: ['Hound'], modelIds: [hound], values: { toughness: '4' }, saves: [] },
          ],
          weapons: [],
        },
      },
    },
  } as typeof book
  // The Prime's list buys Swarm, so it may take Swarm's Enhancement.
  const loaded = { ...held, vs: vsCurrentOf(held.vsRoster!, 'test') }
  /** The InSv each Unit line of the pick's sheet prints as the builder reads it in its list (`rosterDatasheet`). */
  const savesOf = (pick: RosterPick) => {
    const data = { catalogueId: 'cat', entryId: pick.entryId, detachmentIds: ['swarm'], picks: [pick], pickIndex: 0 }
    return rosterDatasheet(loaded, data, () => rosterDatasheetContext(loaded, data), false, null)
      ?.profiles.filter((profile) => profile.type === 'Unit')
      .map((profile) => [profile.name, profile.values.find((value) => value.name === 'InSv') ?? null])
  }

  it('shows the invulnerable save its Enhancement gives it, credited to the Enhancement', () => {
    const prime = (enhancement?: string): RosterPick => ({
      entryId: 'prime',
      vs: { models: { 'host.prime.prime': 1 }, options: {}, ...(enhancement ? { enhancement } : {}) },
    })
    expect([savesOf(prime(synaptoprescience)), savesOf(prime())]).toEqual([
      [['Prime', { name: 'InSv', value: '4+', baseValue: '', modifiers: ['Synaptoprescience'] }]],
      [['Prime', null]],
    ])
  })

  it('puts a save only some models bear on the line whose every model bears it, not on one they share with a model that doesn’t', () =>
    expect(savesOf({ entryId: 'pack', vs: { models: { [leader]: 1, [rider]: 2, [hound]: 1 }, options: {} } })).toEqual([
      ['Rider', null],
      ['Hound', { name: 'InSv', value: '4+', baseValue: '', modifiers: ['Scattershield'] }],
    ]))
})

// A Broadside's Shas'ui and Shas'vre stand on VS Data's one line, and each may take up to two Shield Drones (#3700).
describe('the stat line a VS pick’s bearers of different counts of a piece share', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const drone = 'host.suits.shield-drone'
  const [ui, vre] = ['host.suits.shasui', 'host.suits.shasvre']
  const drones = (carrier: string) =>
    record('Drones', { unit: 'host.suits', carrier, choices: [drone], choose: { min: 0, max: 2 }, per: 'carrier' })
  const book = bookOf({ selectionEntries: [{ id: 'suits', name: 'Broadside Battlesuits', type: 'unit' }] })
  const held = {
    ...book,
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            unit: { 'host.suits': record('Broadside Battlesuits', { faction: 'host', keywords: ['VEHICLE'], sizes: [2] }) },
            model: {
              [ui]: record('Broadside Shas’ui', { unit: 'host.suits', min: 1, max: 1, wargear: {} }),
              [vre]: record('Broadside Shas’vre', { unit: 'host.suits', min: 1, max: 1, wargear: {} }),
            },
            wargear: { [drone]: record('Shield Drone', { rules: [drone] }) },
            'roster-option': { 'host.suits.shasui-drones': drones(ui), 'host.suits.shasvre-drones': drones(vre) },
          },
        },
        { books: { cat: 'host' }, detachments: {}, units: { suits: 'host.suits' }, enhancements: {} },
        null,
        () => 'Broadside Battlesuits',
      ),
      facts: { [`ability:${drone}`]: { characteristics: [{ kind: 'wounds' as const, add: 1, bearerOnly: true as const }] } },
      abilities: { records: { byId: {}, bySheet: {} }, names: { [drone]: 'Shield Drone' } },
    },
    vsProfiles: {
      units: { suits: 'host.suits' },
      lines: {
        'host.suits': {
          models: [],
          unit: [{ id: 'host.suits', name: 'Broadside Battlesuits', values: { toughness: '6', wounds: '8' }, saves: [] }],
          weapons: [],
        },
      },
    },
  } as typeof book
  const loaded = { ...held, vs: vsCurrentOf(held.vsRoster!, 'test') }
  const pick = (onShasui: number, onShasvre: number): RosterPick => ({
    entryId: 'suits',
    vs: {
      models: { [ui]: 1, [vre]: 1 },
      options: { 'host.suits.shasui-drones': { [drone]: onShasui }, 'host.suits.shasvre-drones': { [drone]: onShasvre } },
    },
  })
  /** The Wounds each Unit line of the pick's sheet prints as the builder reads it in its list (`rosterDatasheet`). */
  const woundsOf = (onShasui: number, onShasvre: number) => {
    const data = { catalogueId: 'cat', entryId: 'suits', detachmentIds: [], picks: [pick(onShasui, onShasvre)], pickIndex: 0 }
    return rosterDatasheet(loaded, data, () => rosterDatasheetContext(loaded, data), false, null)
      ?.profiles.filter((profile) => profile.type === 'Unit')
      .map((profile) => [profile.name, profile.values.find((value) => value.name === 'W')?.value])
  }

  it('prints a line for each count of the piece, and the line they share only where a model carries none', () =>
    expect([woundsOf(1, 2), woundsOf(0, 2)]).toEqual([
      [
        ['Broadside Battlesuits (Shield Drone)', '9'],
        ['Broadside Battlesuits (2× Shield Drone)', '10'],
      ],
      [
        ['Broadside Battlesuits', '8'],
        ['Broadside Battlesuits (2× Shield Drone)', '10'],
      ],
    ]))

  it('counts the wounds each model’s line prints, as roster comparisons read them', () =>
    expect(
      unitTotal(
        defaultSnapshot(rosterCombatant(loaded, null, { catalogueId: 'cat', detachmentIds: [], picks: [pick(1, 2)], pickIndex: 0 })!),
        'wounds',
      ),
    ).toBe(19))

  it('stands each model of the builder’s loadout on the line its count prints, the line they share printed for none', () => {
    const data = { catalogueId: 'cat', entryId: 'suits', detachmentIds: [], picks: [pick(1, 2)], pickIndex: 0 }
    const views = rosterLoadoutDatasheets(loaded, data, null)
    const named = new Map(views.selected?.profiles.map((profile) => [profile.id, profile.name]))
    expect(views.carriers.map((carrier) => [carrier.name, carrier.modelProfileIds?.map((id) => named.get(id))])).toEqual([
      ['Broadside Shas’ui', ['Broadside Battlesuits (Shield Drone)']],
      ['Broadside Shas’vre', ['Broadside Battlesuits (2× Shield Drone)']],
    ])
  })
})

describe('a catalogue pick’s shield bearer on the line the catalogue prints for it', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const shield = 'host.squad.storm-shield'
  const shieldWound: CombatRuleEffect = { role: 'defender', phases: ['ranged', 'melee'], wounds: 1, bearerOnly: true }
  const one = (id: string) => [{ id: `${id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }]
  // A line printing `wounds`, or where `gains`, one more when the bearer takes its shield.
  const line = (id: string, wounds: string, gains = false, named = 'Trooper') => ({
    id,
    name: named,
    typeName: 'Unit',
    characteristics: Object.entries({ T: '4', SV: '3+', W: wounds }).map(([name, $text]) => ({ name, typeId: name, $text })),
    ...(gains
      ? {
          modifierGroups: [
            {
              conditions: [{ type: 'atLeast' as const, value: 1, field: 'selections', scope: 'bearer', childId: 'shield-entry' }],
              modifiers: [{ type: 'increment' as const, field: 'W', value: 1 }],
            },
          ],
        }
      : {}),
  })
  // A squad of a trooper and a shield bearer whose line, named `bearerLine`, prints the shield's Wound, or where `gains`,
  // gains it while the shield is taken. VS Data's alias ties the sheet's Storm Shield to its piece, and the options map
  // files the piece under `filedUnder`.
  type Shelf = { gains?: boolean; bearerLine?: string; piece?: string }
  const shelf = (filedUnder: string, { gains = false, bearerLine, piece = 'Thunder hammer and storm shield' }: Shelf = {}) => ({
    ...bookOf({
      selectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: [
            { id: 'trooper', name: 'Trooper', type: 'model', constraints: one('trooper'), profiles: [line('trooper-line', '3')] },
            {
              id: 'bearer',
              name: 'Trooper',
              type: 'model',
              constraints: one('bearer'),
              profiles: [line('bearer-line', gains ? '3' : '4', gains, bearerLine)],
              selectionEntries: [
                {
                  id: 'shield-entry',
                  // A bundle unless named `piece`, as the catalogue credits a change it makes to the bearer's line by the piece's name.
                  name: piece,
                  type: 'upgrade',
                  constraints: one('shield-entry'),
                  profiles: [ability('shield-ability', 'Storm Shield')],
                },
              ],
            },
          ],
        },
      ],
    }),
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            unit: { 'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [2] }) },
            model: { 'host.squad.trooper': record('Trooper', { unit: 'host.squad', min: 2, max: 2, wargear: {} }) },
            wargear: { [shield]: record('Storm shield', { rules: [shield] }) },
            'roster-option': {
              'host.squad.shields': record('Shields', {
                unit: 'host.squad',
                carrier: 'host.squad.trooper',
                choices: [shield],
                choose: { min: 0, max: 1 },
                per: 'unit',
              }),
            },
          },
        },
        { books: { cat: 'host' }, detachments: {}, units: { squad: 'host.squad' }, enhancements: {} },
        null,
        () => 'Squad',
      ),
      facts: {
        [`ability:${shield}`]: {
          combat: {
            judging: { target: null },
            // The unit's own copy, whether or not it is attached, reads the first leaf.
            readings: { 'unit:0:0': [0], 'unit:0:1': [0], 'unit:1:0': [0], 'unit:1:1': [0] },
            leaves: [
              {
                compiled: {
                  choices: [
                    {
                      label: 'Active',
                      effects: [shieldWound],
                    },
                  ],
                  defaultChoice: 1,
                },
                legacy: [],
                legacyDefault: 0,
                roles: ['defender' as const],
              },
            ],
          },
        },
      },
      abilities: { records: { byId: { 'shield-ability': `ability:${shield}` }, bySheet: {} }, names: { [shield]: 'Storm Shield' } },
      shell: { squad: { 'host.squad.shields': { [shield]: [['squad', filedUnder] as [string, string]] } } },
    },
  })
  const groupsOf = (combatant: CombatProjection) =>
    combatUnitTarget(defaultSnapshot(combatant), 'ranged').target?.groups.map(({ models, wounds }) => ({ models, wounds }))
  const fielded = (filedUnder: string, { vs, ...options }: Shelf & { vs?: VsPick } = {}) =>
    groupsOf(
      rosterCombatant(shelf(filedUnder, options), null, {
        catalogueId: 'cat',
        detachmentIds: [],
        picks: [{ entryId: 'squad', ...(vs ? { vs } : {}) }],
        pickIndex: 0,
      })!,
    )
  const fielding = { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'squad' }] }
  // A battle frozen before bearers read their own line's Wounds credits held no `woundsCredits`, and one frozen before
  // sheets held their bearers' lines held no `bearerLines` either.
  const era = { before: ['bearerLines', 'woundsCredits'], base: ['woundsCredits'] }
  const frozenUnit = (filedUnder: string, options: Shelf & { frozen?: keyof typeof era } = {}) => {
    const frozen = frozenCombatIn(shelf(filedUnder, options), null, fielding)
    const absent = options.frozen ? era[options.frozen] : []
    const older = (json: string) => JSON.stringify(JSON.parse(json, (key, value: unknown) => (absent.includes(key) ? undefined : value)))
    const stored = {
      table: frozen.table.map(older),
      units: Object.fromEntries(Object.entries(frozen.units).map(([key, unit]) => [key, older(unit)])),
    }
    return frozenCombatants(stored, fielding.picks, [0], [])![0]!
  }
  const frozenRead = (filedUnder: string, options: Shelf & { frozen?: keyof typeof era } = {}) => groupsOf(frozenUnit(filedUnder, options))

  it('reads the shield’s Wound from the line printed under the model the map files the shield under, not twice', () =>
    expect(fielded('bearer')).toEqual([
      { models: 1, wounds: 3 },
      { models: 1, wounds: 4 },
    ]))

  it('adds it to the bearer where the map files the shield under no line', () =>
    expect(fielded('shield-entry')).toEqual([
      { models: 1, wounds: 3 },
      { models: 1, wounds: 5 },
    ]))

  it('reads the shield’s Wound from the line the catalogue gives it while the option the map files the shield under is taken', () =>
    expect(fielded('shield-entry', { gains: true })).toEqual([
      { models: 1, wounds: 3 },
      { models: 1, wounds: 4 },
    ]))

  it('reads it once for a pick whose saved VS Data choices this release no longer holds, which the catalogue builds', () =>
    expect(fielded('bearer', { vs: { models: { 'host.squad.retired': 2 }, options: {} } })).toEqual([
      { models: 1, wounds: 3 },
      { models: 1, wounds: 4 },
    ]))

  it('reads it once in a battle frozen before sheets held their bearers’ lines, as that battle read it off the line named for it', () =>
    expect(frozenRead('bearer', { frozen: 'before', bearerLine: 'Trooper w/ Storm Shield' })).toEqual([
      { models: 1, wounds: 3 },
      { models: 1, wounds: 4 },
    ]))

  it('reads a battle frozen since by the lines it recorded, not a line’s name', () =>
    expect(frozenRead('shield-entry', { bearerLine: 'Trooper w/ Storm Shield' })).toEqual([
      { models: 1, wounds: 3 },
      { models: 1, wounds: 5 },
    ]))

  // Both models hold the shield: the bearer on its line, which credits the shield's Wound by the rule's name, and the
  // trooper on the squad's plain line, as a Deathwatch Terminator Squad's Sergeant and a Terminator. The piece is named
  // as the rule: a bundle's credit names the bundle, which no freeze ever read for every bearer.
  it.each([
    { frozen: undefined, read: 'by each bearer’s own line', wounds: [4, 4] },
    { frozen: 'base' as const, read: 'for every bearer, as one frozen since sheets held their bearers’ lines read it', wounds: [3, 4] },
    { frozen: 'before' as const, read: 'for every bearer, as one frozen before, whose lines name no rule, read it', wounds: [3, 4] },
  ])('reads a line’s Wounds credit $read', ({ frozen, wounds }) => {
    const unit = frozenUnit('shield-entry', { gains: true, piece: 'Storm shield', frozen })
    const held = unit.carriers.find((carrier) => carrier.abilities)?.abilities
    const read = groupsOf({ ...unit, carriers: unit.carriers.map((carrier) => ({ ...carrier, abilities: held })) })
    expect(read?.flatMap((group) => Array.from({ length: group.models }, () => group.wounds)).toSorted((a, b) => a - b)).toEqual(wounds)
  })
})

describe('the invulnerable save a Detachment VS Data defines gives', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const unitOf = (id: string, name: string, keyword: number) => ({
    id,
    name,
    type: 'unit' as const,
    categoryLinks: [{ id: `${id}-keyword`, targetId: `keyword-${keyword}`, name: keyword ? 'Infantry' : 'Vehicle' }],
    profiles: [{ id: `${id}-profile`, name, typeName: 'Unit', characteristics: [{ name: 'T', $text: '9' }] }],
  })

  // An allied pick's sheet is read with its own book (Book 0) beside the list's (Book 1), whose Detachment it fights in
  // and whose Army Faction, HOST, the rule holds under, though the ally's own book prints none.
  const alliedShelf = (armyFaction: string) => {
    const shelf = shelfOf(
      { categoryEntries: [{ id: 'keyword-0', name: 'Vehicle' }], selectionEntries: [unitOf('walker', 'Walker', 0)] },
      {
        sharedSelectionEntries: [
          {
            id: 'detachment',
            name: 'Detachment',
            type: 'upgrade',
            selectionEntryGroups: [
              { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'shield', name: 'Shield Host', type: 'upgrade' }] },
            ],
          },
        ],
      },
    )
    const allied = vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: record('Host', {}), ally: record('Ally', {}) },
          unit: {
            'host.sentinel': record('Sentinel', { faction: 'host', factionKeywords: ['HOST'], keywords: [], sizes: [1] }),
            // A keyword its unit holds only in a HOST list, as an ally fielded in one.
            'ally.scout': record('Scout', {
              faction: 'ally',
              factionKeywords: ['ALLY'],
              keywords: [],
              conditionalKeywords: [{ keywords: ['HOSTBOUND'], when: { faction: 'host' } }],
              sizes: [1],
            }),
          },
          detachment: { 'host.shield': record('Shield Host', { faction: 'host', rules: ['host.shield.ward'] }) },
        },
      },
      { books: { cat: 'ally', 'cat-1': 'host' }, detachments: { shield: 'host.shield' }, units: {}, enhancements: {} },
      null,
      () => undefined,
    )
    return {
      ...shelf,
      vsRoster: {
        ...allied,
        facts: { 'ability:host.shield.ward': { invulnerableSaveFor: { value: '5+', keywords: ['VEHICLE'] }, armyFaction } },
        abilities: { records: { byId: {}, bySheet: {} }, names: { 'host.shield.ward': 'Ward' } },
      },
    } as typeof shelf
  }
  const alliedList = {
    catalogueId: 'cat',
    listCatalogueId: 'cat-1',
    entryId: 'walker',
    detachmentIds: ['shield'],
    picks: [{ entryId: 'walker', catalogueId: 'cat' }],
    pickIndex: 0,
  }
  const alliedSaveOf = (armyFaction: string) =>
    rosterLoadoutDatasheets(alliedShelf(armyFaction), alliedList, null).selected?.profiles[0]?.values.find((value) => value.name === 'InSv')
      ?.value

  it("gives an allied pick the save of its list's Detachment rule held under the list's Army Faction", () =>
    expect([alliedSaveOf('Host'), alliedSaveOf('Ally')]).toEqual(['5+', undefined]))

  it("reads an allied VS Data unit's keywords by its list's faction, which a Detachment rule's changes ask of it", () => {
    const shelf = alliedShelf('Host')
    const context = rosterDatasheetContext(shelf, alliedList)
    expect(context && vsKeywordsOf(vsDefinitionsOf(shelf)!, context.vsRoster, { unit: 'ally.scout', models: {}, options: {} })).toContain(
      'HOSTBOUND',
    )
  })
})

describe('the abilities a Detachment VS Data defines grants', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const keywords = ['Character', 'Skitarii', 'Infantry', 'Tech-Priest', 'Vehicle']
  const unitOf = (id: string, name: string, held: string[], profiles: ReturnType<typeof ability>[] = []) => ({
    id,
    name,
    type: 'unit' as const,
    categoryLinks: held.map((keyword) => ({ id: `${id}-${keyword}`, targetId: `keyword-${keyword}`, name: keyword })),
    profiles,
  })
  const book = bookOf({
    categoryEntries: keywords.map((keyword) => ({ id: `keyword-${keyword}`, name: keyword })),
    sharedSelectionEntries: [
      {
        id: 'detachment',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'cohort', name: 'Hunter Cohort', type: 'upgrade' }] },
        ],
      },
    ],
    selectionEntries: [
      unitOf('rangers', 'Rangers', ['Skitarii', 'Infantry']),
      // A unit whose datasheet prints the ability the Detachment grants it.
      unitOf('hunters', 'Hunters', ['Skitarii', 'Infantry'], [ability('hunters-stealth', 'Stealth')]),
      unitOf('adherents', 'Adherents', ['Skitarii', 'Infantry'], [ability('adherents-protocol', 'Protocol (Alpha)')]),
      unitOf('tank', 'Tank', ['Vehicle']),
      unitOf('priest', 'Priest', ['Character', 'Tech-Priest']),
      // A datasheet whose VS Data unit's one model is a TECH-PRIEST, which the catalogue doesn't print.
      unitOf('squad', 'Squad', ['Skitarii']),
      // A unit named for a keyword it doesn't hold.
      unitOf('cogitator', 'Tech-Priest', ['Skitarii']),
      // A unit only one of whose models is a TECH-PRIEST.
      {
        ...unitOf('patrol', 'Patrol', ['Skitarii', 'Infantry']),
        selectionEntries: (
          [
            ['alpha', 'Alpha', ['Tech-Priest'], 1],
            ['trooper', 'Trooper', [], 4],
          ] as const
        ).map(([id, name, held, count]) => ({
          ...unitOf(`patrol-${id}`, name, [...held]),
          type: 'model' as const,
          constraints: (['min', 'max'] as const).map((type) => ({
            id: `patrol-${id}-${type}`,
            type,
            value: count,
            field: 'selections',
            scope: 'parent',
          })),
        })),
      },
    ],
  })
  // As VS Data's effect blocks state them: a grant to the units a rule names, to some models, to a CHARACTER leading a
  // unit it names, one under the rule's condition, and one to units the player picks as the battle begins.
  const rules: Record<string, [string, Record<string, unknown>[]]> = {
    'host.cohort.optimisation': ['Stealth Optimisation', [{ ability: 'Stealth', recipientKeywords: ['SKITARII INFANTRY'], to: 'unit' }]],
    'host.cohort.screed': ['Data Screed', [{ ability: 'Baffling Data Screed', models: 'TECH-PRIEST', to: 'models' }]],
    'host.cohort.retinue': [
      'Retinue',
      [{ ability: 'Feel No Pain 4+', recipientKeywords: ['SKITARII'], to: 'leader', whileAttached: true }],
    ],
    'host.cohort.transference': ['Transference', [{ ability: 'Feel No Pain 5+', conditional: true, to: 'unit' }]],
    'host.cohort.ambush': ['Ambush', [{ ability: 'Fights First', picked: {}, recipientKeywords: ['VEHICLE'], to: 'unit' }]],
  }
  type Rules = typeof rules
  const shelfWith = (armyFaction?: string, more: Rules = {}) => {
    const all = { ...rules, ...more }
    return {
      ...book,
      vsRoster: {
        ...vsRosterData(
          {
            release: 'test',
            rulesVersion: { edition: '11th', update: 'test' },
            unavailable: [],
            points: [],
            definitions: {
              faction: { host: record('Host', {}) },
              unit: {
                'host.rangers': record('Rangers', {
                  faction: 'host',
                  factionKeywords: ['HOST'],
                  keywords: ['SKITARII', 'INFANTRY'],
                  sizes: [5],
                }),
                // Units only VS Data defines: one of SKITARII INFANTRY, and one whose one model is a TECH-PRIEST.
                'host.stalkers': record('Stalkers', {
                  faction: 'host',
                  factionKeywords: ['HOST'],
                  keywords: ['SKITARII', 'INFANTRY'],
                  sizes: [5],
                }),
                'host.adepts': record('Adepts', { faction: 'host', factionKeywords: ['HOST'], keywords: ['SKITARII'], sizes: [1] }),
                // The Squad datasheet's unit, its own so the one above stays a unit only VS Data defines.
                'host.acolytes': record('Acolytes', { faction: 'host', factionKeywords: ['HOST'], keywords: ['SKITARII'], sizes: [1] }),
                // One whose Alpha alone is a TECH-PRIEST.
                'host.maniples': record('Maniples', {
                  faction: 'host',
                  factionKeywords: ['HOST'],
                  keywords: ['SKITARII', 'INFANTRY'],
                  sizes: [5],
                }),
              },
              model: {
                'host.rangers.ranger': record('Ranger', { unit: 'host.rangers', min: 5, max: 5, wargear: {} }),
                'host.stalkers.stalker': record('Stalker', { unit: 'host.stalkers', min: 5, max: 5, wargear: {} }),
                'host.adepts.adept': record('Adept', { unit: 'host.adepts', min: 1, max: 1, wargear: {}, keywords: ['TECH-PRIEST'] }),
                'host.acolytes.acolyte': record('Acolyte', {
                  unit: 'host.acolytes',
                  min: 1,
                  max: 1,
                  wargear: {},
                  keywords: ['TECH-PRIEST'],
                }),
                'host.maniples.alpha': record('Alpha', { unit: 'host.maniples', min: 1, max: 1, wargear: {}, keywords: ['TECH-PRIEST'] }),
                'host.maniples.trooper': record('Trooper', { unit: 'host.maniples', min: 4, max: 4, wargear: {} }),
              },
              detachment: { 'host.cohort': record('Hunter Cohort', { faction: 'host', rules: Object.keys(all) }) },
            },
          },
          {
            books: { cat: 'host' },
            detachments: { cohort: 'host.cohort' },
            units: { rangers: 'host.rangers', squad: 'host.acolytes' },
            enhancements: {},
          },
          null,
          () => 'Rangers',
        ),
        facts: Object.fromEntries(
          Object.entries(all).map(([id, [, granted]]) => [
            `ability:${id}`,
            textFactsOfVsData({
              // A keyword grant, as BATTLELINE, sits apart from the abilities a rule grants.
              grants: {
                abilities: granted.filter((grant) => !('keyword' in grant)).map((grant) => ({ ...grant, named: true })),
                ...(granted.some((grant) => 'keyword' in grant) ? { keywords: granted.filter((grant) => 'keyword' in grant) } : {}),
              },
              combat: null,
              ...(armyFaction ? { armyFaction } : {}),
            }),
          ]),
        ),
        abilities: {
          records: { byId: {}, bySheet: {} },
          names: Object.fromEntries(Object.entries(all).map(([id, [name]]) => [id, name])),
        },
      },
    } as typeof book
  }
  const loaded = shelfWith()

  it('counts only a grant a unit holds outright among the abilities deployment reads', () => {
    const names = contextualAbilityNamesIn(loaded, 'cat', 'tank', { selections: [{ id: 'cohort' }, { id: 'tank' }], unitSelectionIndex: 1 })
    expect(names.filter((name) => /stealth|feel no pain|fights first/i.test(name))).toEqual([])
    expect(
      contextualAbilityNamesIn(loaded, 'cat', 'rangers', { selections: [{ id: 'cohort' }, { id: 'rangers' }], unitSelectionIndex: 1 }),
    ).toEqual(['Stealth'])
  })

  // As a list prices its units, which says what deployment each may use.
  const deploymentOf = (shelf: typeof loaded, units: RosterPick[]) =>
    calculateRosterPrice(
      { catalogueId: 'cat', detachmentIds: ['cohort'], disposition: null, waivedRules: ['warlord'], limit: 2000, units },
      shelf,
      null,
    )?.units.map((unit) => unit.formationOptions)

  it('counts a models’ grant for deployment where the list gives the whole unit its keyword', () =>
    expect(
      contextualAbilityNamesIn(
        shelfWith(undefined, { 'host.cohort.acolytes': ['Acolytes', [{ ability: 'Deep Strike', models: 'ACOLYTE', to: 'models' }]] }),
        'cat',
        'patrol',
        {
          selections: [
            { id: 'cohort' },
            {
              id: 'patrol',
              selections: [
                { id: 'patrol-alpha', count: 1 },
                { id: 'patrol-trooper', count: 4 },
              ],
            },
          ],
          unitSelectionIndex: 1,
          // As pricing fields it, with ACOLYTE a Detachment gives the unit, which its catalogue tree doesn't hold.
          unitKeywords: ['Skitarii', 'Infantry', 'Tech-Priest', 'Acolyte'],
        },
      ).includes('Deep Strike'),
    ).toBe(true))

  it('counts a models’ grant for deployment by the models a VS pick fields', () =>
    expect(
      deploymentOf(
        shelfWith(undefined, {
          'host.cohort.shadow': ['Shadow', [{ ability: 'Deep Strike', models: 'TECH-PRIEST', to: 'models' }]],
        }),
        [
          { entryId: 'vs:host.maniples', vs: { models: { 'host.maniples.alpha': 1, 'host.maniples.trooper': 4 }, options: {} } },
          // A model the pick leaves out stands at its minimum.
          { entryId: 'vs:host.maniples', vs: { models: { 'host.maniples.alpha': 1 }, options: {} } },
          { entryId: 'vs:host.adepts', vs: { models: { 'host.adepts.adept': 1 }, options: {} } },
          // A VS pick of a datasheet the catalogue prints without the keyword its VS Data models hold.
          { entryId: 'squad', vs: { models: { 'host.acolytes.acolyte': 1 }, options: {} } },
        ],
      ),
    ).toEqual([[], [], ['deep-strike'], ['deep-strike']]))

  it('counts for deployment only a grant of a deployment ability by its whole name', () =>
    expect(
      deploymentOf(
        shelfWith(undefined, {
          'host.cohort.protocols': [
            'Protocols',
            ['Deep Strike Protocols', 'Infiltrator Protocols', 'Scouts of the Chapter'].map((written) => ({
              ability: written,
              recipientKeywords: ['SKITARII INFANTRY'],
              to: 'unit',
            })),
          ],
        }),
        [{ entryId: 'rangers' }],
      ),
    ).toEqual([[]]))

  it('counts for deployment the grant a unit only VS Data defines holds by its keywords', () =>
    expect(
      deploymentOf(
        shelfWith(undefined, {
          'host.cohort.drop': ['Drop', [{ ability: 'Deep Strike', recipientKeywords: ['SKITARII INFANTRY'], to: 'unit' }]],
        }),
        [{ entryId: 'vs:host.stalkers', vs: { models: { 'host.stalkers.stalker': 5 }, options: {} } }],
      ),
    ).toEqual([['deep-strike']]))
})
