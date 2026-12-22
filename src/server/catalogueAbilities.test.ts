import { describe, expect, it } from 'vitest'
import { contextualAbilityNamesIn } from '../shared/catalogue'
import { calculateRosterPrice } from '../shared/pricing'
import { ability, bookOf } from './catalogue.fixtures'
import { vsRosterData } from '../shared/vsDataLegality'
import { vsCurrentOf } from '../shared/vsCurrent'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { rosterDatasheet, rosterLoadoutDatasheets } from '../shared/rosterReads'
import { defaultSnapshot, unitTotal } from '../shared/combatSnapshots'
import { combatUnitTarget } from '../core/combatUnit'
import type { RosterPick } from '../core/roster'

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
    return rosterDatasheet(loaded, data, false, null)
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
    return rosterDatasheet(loaded, data, false, null)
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
