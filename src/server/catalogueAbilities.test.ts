import { describe, expect, it } from 'vitest'
import { contextualAbilityNamesIn } from '../shared/catalogue'
import { calculateRosterPrice } from '../shared/pricing'
import { bookOf, categories, detachmentWrapper, testVsRoster } from './catalogue.fixtures'
import { vsCurrentOf } from '../shared/vsCurrent'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { rosterDatasheet, rosterLoadoutDatasheets } from '../shared/rosterReads'
import { defaultSnapshot, unitTotal } from '../shared/combatSnapshots'
import { combatUnitTarget } from '../core/combatUnit'
import type { RosterPick } from '../core/roster'
import { record } from '../core/vsRecord.fixtures'

describe('the stat lines a VS pick’s carried wargear changes for some of a line’s models', () => {
  const drone = 'host.team.shield-drone'
  const halo = 'host.team.iron-halo'
  const shelf = {
    ...bookOf({ selectionEntries: [{ id: 'team', name: 'Team', type: 'unit' }] }),
    vsRoster: {
      ...testVsRoster(
        {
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
        { books: { cat: 'host' }, units: { team: 'host.team' } },
        () => 'Team',
      ),
      facts: {
        [`ability:${drone}`]: { characteristics: [{ kind: 'wounds' as const, add: 1, bearerOnly: true as const }] },
      },
      abilities: { records: { byId: {}, bySheet: {} }, names: { [drone]: 'Shield Drone', [halo]: 'Iron Halo' } },
      shell: { team: { 'host.team.drones': { [drone]: [['team/drones', 'drone-entry'] as [string, string]] } } },
    },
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
  }
  const fielded = () =>
    rosterCombatant(shelf, null, {
      catalogueId: 'cat',
      detachmentIds: [],
      picks: [{ entryId: 'team', vs: { models: {}, options: { 'host.team.drones': { [drone]: 1 } } } }],
      pickIndex: 0,
    })!

  it('counts the wounds its sheet prints, as roster comparisons read them', () =>
    expect(unitTotal(defaultSnapshot(fielded()), 'wounds')).toBe(9))

  it('defends its bearer on a line of its own', () =>
    expect(combatUnitTarget(defaultSnapshot(fielded()), 'ranged').target?.groups.map(({ models, wounds }) => ({ models, wounds }))).toEqual(
      [
        { models: 1, wounds: 4 },
        { models: 1, wounds: 5 },
      ],
    ))
})

describe('the invulnerable saves a VS pick’s list gives it on its builder sheet', () => {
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
      ...testVsRoster(
        {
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
        { books: { cat: 'host' }, detachments: { swarm: 'host.swarm' }, units: { prime: 'host.prime', pack: 'host.pack' } },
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
  const drone = 'host.suits.shield-drone'
  const [ui, vre] = ['host.suits.shasui', 'host.suits.shasvre']
  const drones = (carrier: string) =>
    record('Drones', { unit: 'host.suits', carrier, choices: [drone], choose: { min: 0, max: 2 }, per: 'carrier' })
  const book = bookOf({ selectionEntries: [{ id: 'suits', name: 'Broadside Battlesuits', type: 'unit' }] })
  const held = {
    ...book,
    vsRoster: {
      ...testVsRoster(
        {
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
        { books: { cat: 'host' }, units: { suits: 'host.suits' } },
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
  const book = bookOf({
    sharedSelectionEntries: [detachmentWrapper([{ id: 'cohort', name: 'Hunter Cohort' }])],
    selectionEntries: [
      { id: 'squad', name: 'Squad', type: 'unit', categoryLinks: categories('Skitarii') },
      { id: 'patrol', name: 'Patrol', type: 'unit', categoryLinks: categories('Skitarii', 'Infantry') },
    ],
  })
  const unit = (name: string, keywords: string[], size: number) =>
    record(name, { faction: 'host', factionKeywords: ['HOST'], keywords, sizes: [size] })
  /** The book under one Detachment rule making `grant`, as VS Data's effect blocks state it. */
  const shelfGranting = (grant: Record<string, unknown>) =>
    ({
      ...book,
      vsRoster: {
        ...testVsRoster(
          {
            definitions: {
              faction: { host: record('Host', {}) },
              unit: {
                'host.stalkers': unit('Stalkers', ['SKITARII', 'INFANTRY'], 5),
                'host.adepts': record('Adepts', {
                  ...unit('Adepts', ['SKITARII'], 1).data,
                  conditionalKeywords: [{ keywords: ['COVERT'], when: { wargear: 'host.adepts.cloak' } }],
                }),
                // The Squad datasheet's unit, its own so the Adepts stay a unit only VS Data defines.
                'host.acolytes': unit('Acolytes', ['SKITARII'], 1),
                // One whose Alpha alone is a TECH-PRIEST.
                'host.maniples': unit('Maniples', ['SKITARII', 'INFANTRY'], 5),
              },
              model: {
                'host.stalkers.stalker': record('Stalker', { unit: 'host.stalkers', min: 5, max: 5, wargear: {} }),
                'host.adepts.adept': record('Adept', {
                  unit: 'host.adepts',
                  min: 1,
                  max: 1,
                  wargear: { 'host.adepts.cloak': 1 },
                  keywords: ['TECH-PRIEST'],
                }),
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
              wargear: { 'host.adepts.cloak': record('Cloak', {}) },
              detachment: { 'host.cohort': record('Hunter Cohort', { faction: 'host', rules: ['host.cohort.rule'] }) },
            },
          },
          { books: { cat: 'host' }, detachments: { cohort: 'host.cohort' }, units: { squad: 'host.acolytes' } },
          () => 'Squad',
        ),
        facts: { 'ability:host.cohort.rule': textFactsOfVsData({ grants: { abilities: [{ ...grant, named: true }] }, combat: null }) },
        abilities: { records: { byId: {}, bySheet: {} }, names: { 'host.cohort.rule': 'Rule' } },
      },
    }) as typeof book

  // As a list prices its units, which says what deployment each may use.
  const deploymentOf = (shelf: typeof book, units: RosterPick[]) =>
    calculateRosterPrice(
      { catalogueId: 'cat', detachmentIds: ['cohort'], disposition: null, waivedRules: ['warlord'], limit: 2000, units },
      shelf,
      null,
    )?.units.map(({ formationOptions }) => formationOptions)

  it('counts a models’ grant for deployment where the list gives the whole unit its keyword', () =>
    expect(
      contextualAbilityNamesIn(
        shelfGranting({ ability: 'Deep Strike', core: { ability: 'deep-strike' }, models: 'ACOLYTE', to: 'models' }),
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
      deploymentOf(shelfGranting({ ability: 'Deep Strike', core: { ability: 'deep-strike' }, models: 'TECH-PRIEST', to: 'models' }), [
        { entryId: 'vs:host.maniples', vs: { models: { 'host.maniples.alpha': 1, 'host.maniples.trooper': 4 }, options: {} } },
        // A model the pick leaves out stands at its minimum.
        { entryId: 'vs:host.maniples', vs: { models: { 'host.maniples.alpha': 1 }, options: {} } },
        { entryId: 'vs:host.adepts', vs: { models: { 'host.adepts.adept': 1 }, options: {} } },
        // A VS pick of a datasheet the catalogue prints without the keyword its VS Data models hold.
        { entryId: 'squad', vs: { models: { 'host.acolytes.acolyte': 1 }, options: {} } },
      ]),
    ).toEqual([[], [], ['deep-strike'], ['deep-strike']]))

  it('keeps a model-scoped Stealth rule when its selector is supplied by the fielded loadout', () => {
    const shelf = shelfGranting({ ability: 'Stealth', core: { ability: 'stealth' }, models: 'COVERT', to: 'models' })
    shelf.vsProfiles = {
      units: {},
      lines: {
        'host.adepts': {
          models: [],
          unit: [{ id: 'host.adepts.adept', name: 'Adept', values: { toughness: '4', save: '3+', wounds: '2' }, saves: [] }],
          weapons: [],
        },
      },
    }
    shelf.vsRoster!.facts = {
      ...shelf.vsRoster!.facts,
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
    }
    const combatant = rosterCombatant(shelf, null, {
      catalogueId: 'cat',
      detachmentIds: ['cohort'],
      picks: [{ entryId: 'vs:host.adepts', vs: { models: { 'host.adepts.adept': 1 }, options: {} } }],
      pickIndex: 0,
    })
    expect(combatant?.rules).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Stealth', coreAbility: 'stealth' })]))
  })

  it('counts for deployment the grant a unit only VS Data defines holds by its keywords', () =>
    expect(
      deploymentOf(
        shelfGranting({ ability: 'Deep Strike', core: { ability: 'deep-strike' }, recipientKeywords: ['SKITARII INFANTRY'], to: 'unit' }),
        [{ entryId: 'vs:host.stalkers', vs: { models: { 'host.stalkers.stalker': 5 }, options: {} } }],
      ),
    ).toEqual([['deep-strike']]))
})
