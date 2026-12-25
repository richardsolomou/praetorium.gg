import { describe, expect, it } from 'vitest'
import type { CombatCarrier } from '../core/combatLoadout'
import type { Datasheet } from '../core/datasheet'
import { hunterTargets } from '../core/wargearNames'
import { combatUnitTarget, type CombatMember } from '../core/combatUnit'
import { combatSurvivors } from '../core/combatSurvivors'
import { datasheetFixture } from '../core/datasheet.fixtures'
import { vsBearerLineId, vsBuiltUnit, vsHeldCopies } from '../core/vsDataBuild'
import { vsDataDefinitions } from '../core/vsDataConstruction'
import { vsAbilityBearers } from '../core/vsDataRoster'
import { onVsLines, vsCarriersOnBearerLines, vsDataFiring, vsDefenderLines, vsGivenWeaponProfile } from './vsCarrierProfiles'
import type { VsProfilesIndex } from './vsDataProfiles'
import { vsOnlyCarriers } from './vsOnlySheet'

const blade = {
  id: 'vs-blade',
  name: 'Blade',
  melee: true,
  keys: ['blade', 'blademelee'],
  wargear: 'vs-wargear',
  values: { keywords: 'Lethal Hits' },
}
const weaponsIndex = (...weapons: VsProfilesIndex['lines'][string]['weapons']): VsProfilesIndex => ({
  units: { entry: 'unit' },
  lines: { unit: { models: [], unit: [], weapons } },
})
const armed: CombatCarrier[] = [{ name: 'Trooper', models: 1, weapons: [{ name: 'Blade', count: 1, wargear: ['vs-wargear'] }] }]
const fire = (...weapons: Parameters<typeof weaponsIndex>) => vsDataFiring(weaponsIndex(...weapons), 'book', 'entry', armed)

it('keeps the keyword records a VS Data weapon line reads on the profile it fires', () => {
  const fired = fire({ ...blade, keywordRecords: { CONVERSION: 'conversion-12-without-success' } })
  expect(fired.weapons[0]?.keywordRecords).toEqual({ CONVERSION: 'conversion-12-without-success' })
})

it('fires a Hunter mode VS Data limits to some targets against those targets alone', () => {
  const fired = fire(blade, { ...blade, id: 'vs-hunter', name: '➤ Blade - Hunter', onlyAgainst: ['MONSTER', 'VEHICLE'] })
  // Named as the datasheet names a Hunter profile, its targets as it prints them; combat reads them in any case.
  expect(fired.weapons.map((weapon) => hunterTargets(weapon.name))).toEqual([null, ['Monster', 'Vehicle']])
})

it('leaves out a Hunter mode VS Data names no targets for', () => {
  const fired = fire(blade, { ...blade, id: 'vs-hunter', name: '➤ Blade - Hunter' })
  expect([fired.weapons.map((weapon) => weapon.id), fired.carriers[0]?.weapons[0]?.profileIds]).toEqual([['vs-blade'], ['vs-blade']])
})

describe('a weapon whose VS Data profiles in a phase share a name, as a Deathwing chainfist’s', () => {
  it('fires neither where nothing tells them apart', () => {
    const fired = fire(blade, { ...blade, id: 'vs-other' })
    expect([fired.weapons, fired.carriers[0]?.weapons]).toEqual([[], armed[0]!.weapons])
  })

  it('fires both where VS Data limits one of them to its targets', () =>
    expect(fire(blade, { ...blade, id: 'vs-other', onlyAgainst: ['MONSTER', 'VEHICLE'] }).weapons.map(({ name }) => name)).toEqual([
      'Blade',
      'Blade HUNTER:Monster/Vehicle',
    ]))
})

describe('a VS pick defending on VS Data’s own stat lines, each model on its line by its VS Data ID', () => {
  type Line = VsProfilesIndex['lines'][string]['unit'][number]
  const line = (id: string, models: string[], wounds: string, saves: Line['saves'] = []): Line => ({
    id,
    name: id,
    modelIds: models,
    values: { movement: '6"', toughness: '4', save: '3+', wounds, leadership: '6+', 'objective-control': '1' },
    saves,
  })
  const withLines = (lines: Line[]): VsProfilesIndex => ({
    units: { entry: 'unit' },
    lines: { unit: { models: [], unit: lines, weapons: [] } },
  })
  // The catalogue prints its own lines under names VS Data does not use, which no carrier names.
  const catalogueLines = [{ id: 'cat', name: 'Catalogue Name', type: 'Unit', values: [{ name: 'W', value: '9' }] }]
  const groups = (lines: Line[], carriers: CombatCarrier[]) => {
    const fielded = vsDefenderLines(withLines(lines), 'book', 'entry', carriers)!
    const sheet = datasheetFixture({ id: 'entry', name: 'Unit', slug: 'unit', profiles: catalogueLines })
    const target = combatUnitTarget(
      {
        sheet: { ...sheet, defence: fielded.profiles },
        models: carriers.reduce((total, carrier) => total + carrier.models, 0),
        carriers: fielded.carriers,
        rules: [],
      },
      'ranged',
    )
    return target.error ?? target.target?.groups.map(({ models, wounds, invulnerable }) => ({ models, wounds, invulnerable }))
  }
  const carrier = (model: string, models: number): CombatCarrier => ({ name: `VS ${model}`, model, models, weapons: [] })

  it('prints each line under the names a datasheet’s Unit profile gives its characteristics, its Leadership LD', () =>
    expect(
      vsDefenderLines(withLines([line('a', ['a'], '2')]), 'book', 'entry', [carrier('a', 1)])?.profiles[0]?.values.map(({ name }) => name),
    ).toEqual(['M', 'T', 'Sv', 'W', 'LD', 'OC']))

  it('places a model VS Data names apart from the catalogue, as Celestine is Saint Celestine', () =>
    expect(
      groups([line('celestine', ['celestine'], '6'), line('geminae', ['geminae'], '2')], [carrier('celestine', 1), carrier('geminae', 2)]),
    ).toEqual([
      { models: 1, wounds: 6, invulnerable: null },
      { models: 2, wounds: 2, invulnerable: null },
    ]))

  it('places a squad’s models on their line, as a Terminator is no Assault Terminator w/ Lightning Claws', () =>
    expect(
      groups([line('terminator', ['terminator', 'sergeant'], '3', [{ roll: 4 }])], [carrier('terminator', 2), carrier('sergeant', 1)]),
    ).toEqual([{ models: 3, wounds: 3, invulnerable: 4 }]))

  it('keeps each line’s own characteristics apart', () =>
    expect(groups([line('a', ['a'], '2'), line('b', ['b'], '3')], [carrier('a', 2), carrier('b', 1)])).toEqual([
      { models: 2, wounds: 2, invulnerable: null },
      { models: 1, wounds: 3, invulnerable: null },
    ]))

  it('leaves a model whose line prints no Toughness, Save or Wounds out of the target, as a Tidewall’s Defence Platform', () =>
    expect(
      groups(
        [
          { ...line('platform', ['platform'], '-'), values: { movement: '-', toughness: '-', save: '-', wounds: '-' } },
          line('wall', ['wall'], '10'),
        ],
        [carrier('wall', 1), carrier('platform', 1)],
      ),
    ).toEqual([{ models: 1, wounds: 10, invulnerable: null }]))

  it('leaves a unit to the catalogue where a model stands on no VS Data line', () =>
    expect(vsDefenderLines(withLines([line('a', ['a'], '2')]), 'book', 'entry', [carrier('a', 1), carrier('b', 1)])).toBeNull())

  describe('a bearer of wargear VS Data changes a characteristic for', () => {
    const drone = {
      name: 'Shield Drone',
      heldBy: 'vs:drone',
      effects: [{ role: 'defender' as const, phases: ['ranged' as const], bearerOnly: true as const, wounds: 1 }],
    }
    const grants = (ability: string) =>
      ability === 'vs:drone'
        ? { source: 'Shield Drone', changes: [{ kind: 'wounds' as const, add: 1, bearerOnly: true as const }] }
        : undefined
    const target = (rules: (typeof drone)[]) => {
      const fielded = vsDefenderLines(
        withLines([line('ui', ['ui'], '4'), line('vre', ['vre'], '4')]),
        'book',
        'entry',
        [carrier('ui', 1), carrier('vre', 1), { ...carrier('ui', 1), abilities: { 'vs:drone': 1 } }],
        grants,
      )!
      const sheet = {
        ...datasheetFixture({ id: 'entry', name: 'Unit', slug: 'unit', profiles: catalogueLines }),
        defence: fielded.profiles,
      }
      return combatUnitTarget({ sheet, models: 3, carriers: fielded.carriers, rules }, 'ranged').target?.groups.map(
        ({ models, wounds }) => ({ models, wounds }),
      )
    }
    const split = [
      { models: 2, wounds: 4 },
      { models: 1, wounds: 5 },
    ]

    it('stands the bearer on a line of its own with the change', () => expect(target([])).toEqual(split))

    it('counts the change once beside the wargear’s own rule', () => expect(target([drone])).toEqual(split))

    it('adds the change once for each copy its bearer carries, as a Coldstar’s two Shield Drones give it two Wounds', () => {
      const record = (name: string, data: Record<string, unknown>) => ({ name, data })
      const definitions = vsDataDefinitions({
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          unit: { suit: record('Suit', { faction: 'f', keywords: ['VEHICLE'], sizes: [1] }) },
          model: { 'suit.suit': record('Suit', { unit: 'suit', min: 1, max: 1, wargear: {} }) },
          'roster-option': {
            'suit.drones': record('Drones', { unit: 'suit', carrier: 'suit.suit', choose: { min: 0, max: 2 }, choices: ['drone'] }),
          },
          wargear: { drone: record('Shield Drone', { rules: ['drone'] }) },
        },
      })
      const wounds = (drones: number) => {
        const { carriers } = vsBuiltUnit(definitions, 'suit', { models: {}, options: { 'suit.drones': { drone: drones } } })
        const fielded = vsDefenderLines(withLines([line('suit', ['suit.suit'], '6')]), 'book', 'entry', carriers, grants)!
        const sheet = {
          ...datasheetFixture({ id: 'entry', name: 'Unit', slug: 'unit', profiles: catalogueLines }),
          defence: fielded.profiles,
        }
        return combatUnitTarget({ sheet, models: 1, carriers: fielded.carriers, rules: [] }, 'ranged').target?.groups[0]?.wounds
      }
      expect([wounds(1), wounds(2)]).toEqual([7, 8])
    })

    it('adds it for the copies each bearer carries, as a Shas’ui with one Shield Drone beside a Shas’vre with two', () => {
      const record = (name: string, data: Record<string, unknown>) => ({ name, data })
      const model = (id: string) => record(id, { unit: 'suits', min: 1, max: 1, wargear: {} })
      const drones = (bearer: string) =>
        record('Drones', { unit: 'suits', carrier: bearer, choose: { min: 0, max: 2 }, choices: ['drone'], per: 'carrier' })
      const definitions = vsDataDefinitions({
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          unit: { suits: record('Suits', { faction: 'f', keywords: ['VEHICLE'], sizes: [2] }) },
          model: { 'suits.ui': model('Shas’ui'), 'suits.vre': model('Shas’vre') },
          'roster-option': { 'suits.ui-drones': drones('suits.ui'), 'suits.vre-drones': drones('suits.vre') },
          wargear: { drone: record('Shield Drone', { rules: ['drone'] }) },
        },
      })
      const read = (ui: number, vre: number) => {
        const picked = { unit: 'suits', models: {}, options: { 'suits.ui-drones': { drone: ui }, 'suits.vre-drones': { drone: vre } } }
        const { carriers } = vsBuiltUnit(definitions, 'suits', picked)
        const fielded = vsDefenderLines(
          withLines([line('ui', ['suits.ui'], '6'), line('vre', ['suits.vre'], '6')]),
          'book',
          'entry',
          carriers,
          grants,
        )!
        const sheet = {
          ...datasheetFixture({ id: 'entry', name: 'Unit', slug: 'unit', profiles: catalogueLines }),
          defence: fielded.profiles,
        }
        const fieldedGroups = combatUnitTarget({ sheet, models: 2, carriers: fielded.carriers, rules: [] }, 'ranged').target?.groups ?? []
        return {
          // The builder's sheet reads its bearers' copies, as the simulator's lines do.
          copies: vsAbilityBearers(definitions, picked, 'drone').map((group) => group.copies ?? 1),
          wounds: fieldedGroups.flatMap((group) => Array.from({ length: group.models }, () => group.wounds)).toSorted((a, b) => a - b),
        }
      }
      expect([read(1, 2), read(2, 2)]).toEqual([
        { copies: [1, 2], wounds: [7, 8] },
        { copies: [2, 2], wounds: [8, 8] },
      ])
    })

    it('adds it to each Shas’ui once a weapon swap splits two Shas’ui with one each onto two lines', () => {
      const record = (name: string, data: Record<string, unknown>) => ({ name, data })
      const definitions = vsDataDefinitions({
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          unit: { pair: record('Pair', { faction: 'f', keywords: ['VEHICLE'], sizes: [2] }) },
          model: { 'pair.ui': record('Shas’ui', { unit: 'pair', min: 2, max: 2, wargear: { fist: 1 } }) },
          // Options apply in ID order, as a Fireknife's do: the swap splits the Shas'ui before the drones go on.
          'roster-option': {
            'pair.plasma': record('Swap', {
              unit: 'pair',
              carrier: 'pair.ui',
              choose: { min: 0, max: 1 },
              choices: ['gun'],
              replaces: { fist: 1 },
              per: 'carrier',
            }),
            'pair.wargear': record('Drones', {
              unit: 'pair',
              carrier: 'pair.ui',
              choose: { min: 0, max: 1 },
              choices: ['drone'],
              per: 'carrier',
            }),
          },
          wargear: { drone: record('Shield Drone', { rules: ['drone'] }), fist: record('Fist', {}), gun: record('Gun', {}) },
        },
      })
      const picked = { unit: 'pair', models: {}, options: { 'pair.plasma': { gun: 1 }, 'pair.wargear': { drone: 2 } } }
      const { carriers } = vsBuiltUnit(definitions, 'pair', picked)
      const fielded = vsDefenderLines(withLines([line('ui', ['pair.ui'], '6')]), 'book', 'entry', carriers, grants)!
      const sheet = {
        ...datasheetFixture({ id: 'entry', name: 'Unit', slug: 'unit', profiles: catalogueLines }),
        defence: fielded.profiles,
      }
      const splitGroups = combatUnitTarget({ sheet, models: 2, carriers: fielded.carriers, rules: [] }, 'ranged').target?.groups ?? []
      // The build gives each Shas'ui one drone, as the sheet counts them, so each gains one Wound.
      expect({
        copies: vsAbilityBearers(definitions, picked, 'drone').map((group) => group.copies ?? 1),
        wounds: splitGroups.flatMap((group) => Array.from({ length: group.models }, () => group.wounds)).toSorted((a, b) => a - b),
      }).toEqual({ copies: [1], wounds: [7, 7] })
    })
  })

  describe('a VS pick’s own sheet beside the lines it defends on', () => {
    const sheet = datasheetFixture({ id: 'entry', name: 'Unit', slug: 'unit', profiles: catalogueLines })
    const fielded = onVsLines(withLines([line('a', ['a'], '2'), line('b', ['b'], '3')]), 'book', 'entry', {
      sheet,
      carriers: [carrier('a', 2), carrier('b', 1)],
    })

    it('keeps the catalogue’s lines, which the datasheet and summary read', () => expect(fielded.sheet.profiles).toEqual(catalogueLines))

    it('defends on VS Data’s lines', () =>
      expect(
        combatUnitTarget({ sheet: fielded.sheet, models: 3, carriers: fielded.carriers, rules: [] }, 'ranged').target?.groups.map(
          ({ models, wounds }) => ({ models, wounds }),
        ),
      ).toEqual([
        { models: 2, wounds: 2 },
        { models: 1, wounds: 3 },
      ]))

    it('loses models as its catalogue lines let it, attacking or defending at reduced health', () =>
      expect(combatSurvivors(fielded.carriers, 2, fielded.sheet)?.map((survivor) => survivor.models)).toEqual([2]))
  })
})

describe('a VS pick whose wargear changes the characteristics of some of a line’s models', () => {
  const stats = (wounds: string, extra: object = {}) =>
    [
      { name: 'T', value: '5' },
      { name: 'Sv', value: '3+' },
      { name: 'W', value: wounds, ...extra },
    ] as Datasheet['profiles'][number]['values']
  const line = (id: string, name: string, values: Datasheet['profiles'][number]['values']) => ({ id, name, type: 'Unit', values })
  const drone = {
    name: 'Shield Drone',
    heldBy: 'vs:drone',
    effects: [{ role: 'defender' as const, phases: ['ranged' as const], bearerOnly: true as const, wounds: 1 }],
  }
  const carriers = [
    { name: 'Shas’ui', models: 1, weapons: [] },
    { name: 'Shas’vre', models: 1, weapons: [] },
    { name: 'Shas’ui', models: 1, weapons: [], abilities: { 'vs:drone': 1 } },
  ]
  const defender = (profiles: Datasheet['profiles']): CombatMember => {
    const sheet = datasheetFixture({ id: 'team', name: 'Team', slug: 'team', keywords: ['Battlesuit'], profiles })
    return { sheet, models: 3, carriers: vsCarriersOnBearerLines(carriers, profiles), rules: [drone] }
  }
  const groups = (member: CombatMember) =>
    combatUnitTarget(member, 'ranged').target?.groups.map(({ models, toughness, save, wounds }) => ({ models, toughness, save, wounds }))
  const plain = [line('ui', 'Shas’ui', stats('4')), line('vre', 'Shas’vre', stats('4'))]
  const withBearerLine = [
    plain[0]!,
    line(vsBearerLineId('ui', 'vs:drone'), 'Shas’ui (Shield Drone)', stats('5', { baseValue: '4', modifiers: ['Shield Drone'] })),
    plain[1]!,
  ]

  it('defends its bearer at the wounds its bearer line prints, once', () =>
    expect(groups(defender(withBearerLine))).toEqual([
      { models: 2, toughness: 5, save: 3, wounds: 4 },
      { models: 1, toughness: 5, save: 3, wounds: 5 },
    ]))

  it('stands a model its build gave none of the piece on the fewest copies’ line where its line’s models each bear some', () => {
    // The sheet prints no "Suits" line: its Shas'ui bear one drone each and its Shas'vre two, though the build stacked the
    // Shas'ui's both on one of them.
    const profiles = [
      line(vsBearerLineId('suits', 'vs:drone'), 'Suits (Shield Drone)', stats('5')),
      line(vsBearerLineId('suits', vsHeldCopies('vs:drone', 2)), 'Suits (2× Shield Drone)', stats('6')),
    ]
    const placed = vsCarriersOnBearerLines(
      [
        { name: 'Broadside Shas’ui', models: 1, weapons: [], abilities: { 'vs:drone': 1 } },
        { name: 'Broadside Shas’ui', models: 1, weapons: [] },
        { name: 'Broadside Shas’vre', models: 1, weapons: [], abilities: { 'vs:drone': 1 }, copies: { 'vs:drone': 2 } },
      ],
      profiles,
    )
    expect(placed.map((carrier) => carrier.modelProfileIds)).toEqual([[profiles[0]!.id], [profiles[0]!.id], [profiles[1]!.id]])
  })

  it('keeps a model of another line on its own line where every model of the shared one bears some of the piece', () => {
    // The sheet prints no "Suits" line, its Shas'ui bearing one drone and its Shas'vre two, beside a "Pilot" line whose
    // Gunner no line is named for: the Gunner stands on the Pilot line, not on the Suits' drone line.
    const profiles = [
      line(vsBearerLineId('vs:suits', 'vs:drone'), 'Suits (Shield Drone)', stats('5')),
      line(vsBearerLineId('vs:suits', vsHeldCopies('vs:drone', 2)), 'Suits (2× Shield Drone)', stats('6')),
      line('vs:pilot', 'Pilot', stats('4')),
    ]
    type Line = VsProfilesIndex['lines'][string]['unit'][number]
    const unitLine = (id: string, modelIds: string[]): Line => ({
      id,
      name: id === 'suits' ? 'Suits' : 'Pilot',
      modelIds,
      values: {},
      saves: [],
    })
    const twoLines: CombatCarrier[] = [
      { name: 'Broadside Shas’ui', model: 'ui', models: 1, weapons: [], abilities: { 'vs:drone': 1 } },
      { name: 'Pilot Gunner', model: 'gunner', models: 1, weapons: [] },
    ]
    const placed = vsOnlyCarriers(
      [unitLine('suits', ['ui', 'vre']), unitLine('pilot', ['gunner'])],
      vsCarriersOnBearerLines(twoLines, profiles),
      profiles,
    )
    expect(placed.map(({ modelProfileIds, keywords }) => [modelProfileIds, keywords])).toEqual([
      [[profiles[0]!.id], ['Suits']],
      [['vs:pilot'], ['Pilot']],
    ])
  })
})

describe('the weapon a VS Data record gives', () => {
  const givenBlade = {
    range: 'melee' as const,
    attacks: 4,
    skill: 2,
    strength: 5,
    armourPenetration: -2,
    damage: 'D3',
    keywords: ['lance'],
  }
  const printing = (given: ReturnType<typeof vsGivenWeaponProfile>) => [
    given.type,
    ...given.values.map(({ name, value }) => `${name} ${value}`),
  ]

  it('prints a melee weapon as the datasheet does', () => {
    expect(printing(vsGivenWeaponProfile('given:blade', { weapon: 'Blade', profile: givenBlade }, ['Lance']))).toEqual([
      'Melee Weapons',
      'Range Melee',
      'A 4',
      'WS 2+',
      'S 5',
      'AP -2',
      'D D3',
      'Keywords Lance',
    ])
  })

  // A ranged weapon's skill is its Ballistic Skill.
  it('prints a ranged weapon with its range and Ballistic Skill', () => {
    const gun = { ...givenBlade, range: 24, skill: 3 }
    expect(printing(vsGivenWeaponProfile('given:gun', { weapon: 'Gun', profile: gun }, ['Lance']))).toEqual([
      'Ranged Weapons',
      'Range 24"',
      'A 4',
      'BS 3+',
      'S 5',
      'AP -2',
      'D D3',
      'Keywords Lance',
    ])
  })
})
