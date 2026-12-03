import { describe, expect, it } from 'vitest'
import {
  catalogueInstruction,
  canAddPooledOption,
  changedDraftSpreadCounts,
  choiceRemoval,
  donorPriority,
  increaseBlocked,
  type LoadoutChoice,
  type LoadoutModel,
  loadoutFixedCount,
  loadoutRowCount,
  loadoutInstructions,
  viewedWeapons,
  modelCount,
  ordered,
  orderedModelWargear,
  poolChangeUpdates,
  pressedCounts,
  poolHandlers,
  relativeSpread,
  rowCarries,
  orderedChoices,
  replacementChoice,
  spreadHandlers,
  uniqueWeaponProfiles,
  unmodeledGrantedWeapons,
  optionNameMatches,
  weaponProfilesFor,
  weaponTotals,
  wholeSquadTakes,
  withDraftSpreadCounts,
} from './loadoutModel'
import { sameWargear } from '../../../../core/wargearNames'
import { vsModelKinds, vsUnitChoices } from '../../../../core/unitChoices'
import type { VsRosterUnit } from '../../../../core/vsDataRoster'
import { choiceCard } from './loadoutChoices'
import { vsFirstFielding, vsWithChoice } from '../../../../core/vsDataUnit'
import { definitions } from '../../../../core/vsUnit.fixtures'

const option = (id: string, count: number, max: number) => ({ id, name: id, points: 0, count, min: 0, max })

const choice = (options: LoadoutChoice['options'], room: number, optional = false): LoadoutChoice => ({
  key: 'group',
  name: 'Group',
  chosen: '',
  optional,
  carried: false,
  room,
  uniform: false,
  owner: null,
  options,
})

const weapon = (name: string, type: string) => ({ id: name, name, type, values: [] })

describe('melee weapons by kind of model', () => {
  const alpha = (...fixed: string[]): LoadoutModel => ({
    name: 'Alpha',
    fixed: fixed.map((name) => ({ name })),
    members: [{ id: 'alpha', choiceKey: null, baseCount: 1 }],
    rows: [],
  })
  const melee = (name: string, keywords = '-') => ({
    ...weapon(name, 'Melee Weapons'),
    values: [{ name: 'Keywords', value: keywords }],
  })
  const unit = (...models: LoadoutModel[]) => ({
    models,
    choices: [],
    size: { min: 1, max: 10, models: models.reduce((total, model) => total + modelCount(model, []), 0), resizable: true },
  })
  const trooper = { ...alpha('Close combat weapon'), name: 'Trooper', members: [{ id: 'trooper', choiceKey: null, baseCount: 4 }] }

  it('asks a model holding two melee weapons to choose one', () => {
    const profiles = [melee('Close combat weapon'), melee('Alpha combat weapon')]

    expect(viewedWeapons(unit(alpha('Close combat weapon', 'Alpha combat weapon')), profiles, profiles).melee[0]?.choose).toBe(true)
  })

  it('gives a leader the weapon its card names even where VS Data curls the apostrophe the profile keeps straight', () => {
    const dragon = {
      ...alpha('Close combat weapon', 'Dragon fusion gun'),
      name: 'Fire Dragon',
      members: [{ id: 'dragon', choiceKey: null, baseCount: 4 }],
    }
    const exarch = { ...alpha('Close combat weapon', 'Exarch’s Dragon fusion gun'), name: 'Fire Dragon Exarch' }
    const profiles = [
      weapon('Dragon Fusion Gun', 'Ranged Weapons'),
      weapon("Exarch's Dragon Fusion Gun", 'Ranged Weapons'),
      melee('Close combat weapon'),
    ]

    expect(viewedWeapons(unit(dragon, exarch), profiles, profiles).ranged.map((profile) => `${profile.count} ${profile.name}`)).toEqual([
      '4 Dragon Fusion Gun',
      "1 Exarch's Dragon Fusion Gun",
    ])
  })

  it('does not count an Extra Attacks weapon as a choice', () => {
    const profiles = [melee('Close combat weapon'), melee('Mechadendrites', 'Extra Attacks')]

    expect(viewedWeapons(unit(alpha('Close combat weapon', 'Mechadendrites')), profiles, profiles).melee[0]?.choose).toBe(false)
  })

  it('asks a lone character to choose between its weapon and an enhancement weapon no card holds', () => {
    const profiles = [melee('Close combat weapon'), melee("Imperium's Sword")]

    expect(viewedWeapons(unit(alpha('Close combat weapon')), profiles, profiles).melee[0]?.choose).toBe(true)
  })

  it('keeps a melee weapon no card holds when the unit has several kinds of model', () => {
    const profiles = [melee('Close combat weapon'), melee('Alpha combat weapon'), melee('Squad blade')]
    const groups = viewedWeapons(unit(alpha('Close combat weapon', 'Alpha combat weapon'), trooper), profiles, profiles).melee

    expect(groups.flatMap((group) => group.weapons.map(({ name }) => name))).toContain('Squad blade')
  })

  it('lists a weapon a card holds even when the equipped profiles leave it out', () => {
    const profiles = [weapon('Boltgun', 'Ranged Weapons'), melee('Close combat weapon')]

    expect(viewedWeapons(unit(alpha('Boltgun', 'Close combat weapon')), profiles, []).ranged.map(({ name }) => name)).toEqual(['Boltgun'])
  })

  it('reads as one list when no model has to choose', () => {
    const profiles = [melee('Close combat weapon')]

    expect(viewedWeapons(unit(alpha('Close combat weapon'), trooper), profiles, profiles).melee.map(({ name }) => name)).toEqual([''])
  })

  it('asks a unit without model cards to choose when it holds more melee weapons than models', () => {
    const profiles = [melee('Power fist'), melee('Power weapon')]

    expect(viewedWeapons({ ...unit(alpha()), models: [] }, profiles, profiles).melee[0]?.choose).toBe(true)
  })
})

it('counts each weapon a bundle holds, as a tank with a flamer and a pair of flamer sponsons holds three', () => {
  const hull = vsWithChoice(definitions, vsFirstFielding(definitions, 'host.tank'), 'host.tank.hull', { 'host.flamer': 1 })
  const tank = vsWithChoice(definitions, hull, 'host.tank.sponsons', { 'host.flamers': 1 })
  const taken = (key: string, id: string) => ({ ...choice([option(id, 1, 1)], 1, true), key })
  const unit = {
    models: vsModelKinds(definitions, tank),
    choices: [taken('host.tank.hull', 'host.flamer'), taken('host.tank.sponsons', 'host.flamers')],
    size: { min: 1, max: 1, models: 1, resizable: false },
  }
  const profiles = [weapon('Flamer', 'Ranged Weapons')]

  expect(viewedWeapons(unit, profiles, profiles).ranged.map((profile) => profile.count)).toEqual([3])
})

describe('a choice labelled with its place on the model', () => {
  const read = (picked: VsRosterUnit, models: number) => {
    const unit = {
      models: vsModelKinds(definitions, picked),
      choices: vsUnitChoices(definitions, picked),
      size: { min: models, max: models, models, resizable: false },
    }
    const captions = unit.models
      .flatMap((model) => choiceCard(model, unit.choices))
      .flatMap((entry) => (entry.kind === 'box' ? [entry.box.line] : []))
      .map((line) => [line.label, line.text])
    return { unit, captions }
  }
  const profiles = ['Cannon', 'Flamer', 'Rifle', 'Sword', 'Pistol'].map((name) => weapon(name, 'Ranged Weapons'))
  const equipped = (...names: string[]) => profiles.filter((profile) => names.includes(profile.name))

  it('says the place beside the caption when built, and before each weapon a choice holds when read', () => {
    const hull = vsWithChoice(definitions, vsFirstFielding(definitions, 'host.tank'), 'host.tank.hull', { 'host.flamer': 1 })
    const { unit, captions } = read(vsWithChoice(definitions, hull, 'host.tank.sponsons', { 'host.flamers': 1 }), 1)

    expect(captions).toEqual([
      ['Hull weapon', 'One of these'],
      ['Sponsons', 'Optional'],
    ])
    expect(viewedWeapons(unit, profiles, equipped('Flamer')).slotOf('Flamer')).toBe('Hull weapon, Sponsons')
  })

  it('says no place before a weapon only some of which a labelled choice holds', () => {
    const hull = vsWithChoice(definitions, vsFirstFielding(definitions, 'host.tank'), 'host.tank.hull', { 'host.flamer': 1 })
    const { unit } = read(vsWithChoice(definitions, hull, 'host.tank.sponsons', { 'host.flamers': 1 }), 1)
    // The hull's flamer comes through a choice without a label, the sponsons' two through one with it.
    const choices = unit.choices.map(({ slotLabel, ...rest }) => (rest.key === 'host.tank.hull' ? rest : { ...rest, slotLabel }))
    const viewed = viewedWeapons({ ...unit, choices }, profiles, equipped('Flamer'))

    expect([viewed.ranged.find(({ name }) => name === 'Flamer')?.count, viewed.slotOf('Flamer')]).toEqual([3, undefined])
  })

  it('says no place before a weapon the model also carries where no box touches it', () => {
    const { unit } = read(
      vsWithChoice(definitions, vsFirstFielding(definitions, 'host.tank'), 'host.tank.sponsons', { 'host.flamers': 1 }),
      1,
    )
    // The sponsons' two flamers come through a labelled choice, and the tank carries a third of its own.
    const models = unit.models.map((model) => ({ ...model, fixed: [...model.fixed, { name: 'Flamer' }] }))

    expect(viewedWeapons({ ...unit, models }, profiles, equipped('Cannon', 'Flamer')).slotOf('Flamer')).toBeUndefined()
  })

  it("says no place before a squad's weapon a labelled box can replace on several models", () => {
    const { unit } = read(vsFirstFielding(definitions, 'host.squad'), 5)
    // The sergeant's rifle fills its box's place on a card of one, but the troopers' four sit on a card of several.
    const labels: Record<string, string> = {
      'host.squad.sergeant-rifle': "Sergeant's weapon",
      'host.squad.trooper-rifle': 'Special weapons',
    }
    const choices = unit.choices.map((one) => (labels[one.key] ? { ...one, slotLabel: labels[one.key] } : one))

    expect(viewedWeapons({ ...unit, choices }, profiles, equipped('Rifle')).slotOf('Rifle')).toBeUndefined()
  })

  it('says no place before a second default weapon its card keeps outside the box', () => {
    // As a Telemon: two cannons, and a hull swap replacing one of them with the rifle.
    const tank = (hull: number) => {
      const picked = hull
        ? vsWithChoice(definitions, vsFirstFielding(definitions, 'host.tank'), 'host.tank.hull', { 'host.flamer': 1 })
        : vsFirstFielding(definitions, 'host.tank')
      const { unit } = read(picked, 1)
      const models = unit.models.map((model) => ({
        ...model,
        fixed: [
          { name: 'Cannon', count: 2 - hull },
          { name: 'Rifle', count: 1 - hull },
        ],
      }))
      const choices = unit.choices.map((one) =>
        one.key === 'host.tank.hull'
          ? {
              ...one,
              replaces: [
                { name: 'Cannon', count: 1, points: 0 },
                { name: 'Rifle', count: 1, points: 0 },
              ],
            }
          : one,
      )
      return viewedWeapons({ ...unit, models, choices }, profiles, equipped('Cannon', 'Rifle', 'Flamer'))
    }

    expect([tank(0).slotOf('Rifle'), tank(0).slotOf('Cannon'), tank(1).slotOf('Cannon')]).toEqual(['Hull weapon', undefined, undefined])
  })

  it('says no place before default weapons a box replaces only as a set', () => {
    // As a Termite's "2 Combi-bolter": the card lists the cannons apart, so they stand outside the swap's box.
    const { unit } = read(vsFirstFielding(definitions, 'host.tank'), 1)
    const models = unit.models.map((model) => ({ ...model, fixed: model.fixed.map((piece) => ({ ...piece, count: 2 })) }))
    const choices = unit.choices.map((one) =>
      one.key === 'host.tank.hull' ? { ...one, replaces: [{ name: '2 Cannon', count: 1, points: 0 }] } : one,
    )

    expect(viewedWeapons({ ...unit, models, choices }, profiles, equipped('Cannon')).slotOf('Cannon')).toBeUndefined()
  })

  it('says each kind of model only its own places for a melee weapon both hold', () => {
    const hammer: LoadoutChoice = {
      ...choice([option('Hammer', 0, 1)], 1, true),
      key: 'champion',
      ownSlot: true,
      replaces: [{ name: 'Sword', count: 1, points: 0 }],
      slotLabel: "Champion's weapon",
    }
    const champion: LoadoutModel = {
      name: 'Champion',
      fixed: [{ name: 'Sword' }, { name: 'Axe' }],
      members: [{ id: 'champion', choiceKey: null, baseCount: 1 }],
      rows: [{ name: 'Hammer', choiceKey: 'champion', optionId: 'Hammer' }],
    }
    const warrior: LoadoutModel = {
      name: 'Warrior',
      fixed: [{ name: 'Sword', count: 4 }],
      members: [{ id: 'warrior', choiceKey: null, baseCount: 4 }],
      rows: [],
    }
    const melee = ['Sword', 'Axe', 'Hammer'].map((name) => weapon(name, 'Melee Weapons'))
    const viewed = viewedWeapons(
      { models: [champion, warrior], choices: [hammer], size: { min: 5, max: 5, models: 5, resizable: false } },
      melee,
      melee.filter(({ name }) => name !== 'Hammer'),
    )

    expect([...viewed.melee.map((group) => [group.name, group.slotOf('Sword')]), viewed.slotOf('Sword')]).toEqual([
      ['Champion', "Champion's weapon"],
      ['Warrior', undefined],
      undefined,
    ])
  })

  it('says no place before a stack of default weapons its box can replace only some of', () => {
    const { unit } = read(vsFirstFielding(definitions, 'host.tank'), 1)
    // As a Malcador Defender: seven cannons, and a hull swap for one of them.
    const models = unit.models.map((model) => ({ ...model, fixed: [{ name: 'Cannon', count: 7 }] }))

    expect(viewedWeapons({ ...unit, models }, profiles, equipped('Cannon')).slotOf('Cannon')).toBeUndefined()
  })

  it('says no place before a default weapon whose box a shared limit has closed', () => {
    const { unit } = read(vsFirstFielding(definitions, 'host.tank'), 1)
    // Another box has used the limit this one shares, so none of its options has room left.
    const choices = unit.choices.map((one) =>
      one.key === 'host.tank.hull' ? { ...one, options: one.options.map((offered) => ({ ...offered, max: 0 })) } : one,
    )

    expect(viewedWeapons({ ...unit, choices }, profiles, equipped('Cannon')).slotOf('Cannon')).toBeUndefined()
  })

  it('says no place before default weapons a box can replace only one answer at a time', () => {
    const { unit } = read(vsFirstFielding(definitions, 'host.tank'), 1)
    // Two cannons, and a hull swap with room for two answers that each replace one.
    const models = unit.models.map((model) => ({ ...model, fixed: [{ name: 'Cannon', count: 2 }] }))
    const choices = unit.choices.map((one) => (one.key === 'host.tank.hull' ? { ...one, room: 2 } : one))

    expect(viewedWeapons({ ...unit, models, choices }, profiles, equipped('Cannon')).slotOf('Cannon')).toBeUndefined()
  })

  it("says no place before default sets a box's one answer replaces only one of", () => {
    const { unit } = read(vsFirstFielding(definitions, 'host.tank'), 1)
    // Four cannons and two rifles, and a hull swap replacing two cannons and a rifle once.
    const models = unit.models.map((model) => ({
      ...model,
      fixed: [
        { name: 'Cannon', count: 4 },
        { name: 'Rifle', count: 2 },
      ],
    }))
    const choices = unit.choices.map((one) =>
      one.key === 'host.tank.hull'
        ? {
            ...one,
            replaces: [
              { name: 'Cannon', count: 2, points: 0 },
              { name: 'Rifle', count: 1, points: 0 },
            ],
          }
        : one,
    )

    expect(viewedWeapons({ ...unit, models, choices }, profiles, equipped('Cannon', 'Rifle')).slotOf('Cannon')).toBeUndefined()
  })

  it('says only the places of the open boxes that can replace a default weapon', () => {
    const { unit } = read(vsFirstFielding(definitions, 'host.tank'), 1)
    // The hull swap's limit is used up elsewhere; a turret swap for the same cannon is still open.
    const turret = { ...unit.choices.find((one) => one.key === 'host.tank.hull')!, key: 'host.tank.turret', slotLabel: 'Turret' }
    const choices = [
      ...unit.choices.map((one) =>
        one.key === 'host.tank.hull' ? { ...one, options: one.options.map((offered) => ({ ...offered, max: 0 })) } : one,
      ),
      turret,
    ]
    const models = unit.models.map((model) => ({
      ...model,
      rows: [...model.rows, ...turret.options.map((offered) => ({ name: offered.name, choiceKey: turret.key, optionId: offered.id }))],
    }))

    expect(viewedWeapons({ ...unit, models, choices }, profiles, equipped('Cannon')).slotOf('Cannon')).toBe('Turret')
  })

  it('says no place before a default weapon beside a swap already taken', () => {
    const hull = vsWithChoice(definitions, vsFirstFielding(definitions, 'host.tank'), 'host.tank.hull', { 'host.flamer': 1 })
    const { unit } = read(hull, 1)
    // Room for two hull swaps, one taken, and a cannon left beside it that the swap still offers to replace.
    const models = unit.models.map((model) => ({ ...model, fixed: [{ name: 'Cannon', count: 1 }] }))
    const choices = unit.choices.map((one) =>
      one.key === 'host.tank.hull' ? { ...one, room: 2, options: one.options.map((offered) => ({ ...offered, max: 2 })) } : one,
    )

    expect(viewedWeapons({ ...unit, models, choices }, profiles, equipped('Cannon', 'Flamer')).slotOf('Cannon')).toBeUndefined()
  })

  it('says no place before a default weapon in a box where another swap is taken', () => {
    const hull = vsWithChoice(definitions, vsFirstFielding(definitions, 'host.tank'), 'host.tank.hull', { 'host.flamer': 1 })
    const { unit } = read(hull, 1)
    // Two cannons: the hull swap has taken one, and a turret swap for the other shares their box, untaken.
    const turret = {
      ...unit.choices.find((one) => one.key === 'host.tank.hull')!,
      key: 'host.tank.turret',
      slotLabel: 'Turret',
      chosen: '',
      options: unit.choices.find((one) => one.key === 'host.tank.hull')!.options.map((offered) => ({ ...offered, count: 0 })),
    }
    const models = unit.models.map((model) => ({
      ...model,
      fixed: [{ name: 'Cannon', count: 1 }],
      rows: [...model.rows, ...turret.options.map((offered) => ({ name: offered.name, choiceKey: turret.key, optionId: offered.id }))],
    }))

    expect(
      viewedWeapons({ ...unit, models, choices: [...unit.choices, turret] }, profiles, equipped('Cannon', 'Flamer')).slotOf('Cannon'),
    ).toBeUndefined()
  })

  it('says no place before a default weapon a swap taken in another box also replaced', () => {
    const hull = vsWithChoice(definitions, vsFirstFielding(definitions, 'host.tank'), 'host.tank.hull', { 'host.flamer': 1 })
    const { unit } = read(hull, 1)
    // The taken hull swap replaced a cannon and the rifle together; a turret swap for the other cannon is untaken.
    const turret = {
      ...unit.choices.find((one) => one.key === 'host.tank.hull')!,
      key: 'host.tank.turret',
      slotLabel: 'Turret',
      chosen: '',
      options: unit.choices.find((one) => one.key === 'host.tank.hull')!.options.map((offered) => ({ ...offered, count: 0 })),
    }
    const choices = [
      ...unit.choices.map((one) =>
        one.key === 'host.tank.hull'
          ? {
              ...one,
              replaces: [
                { name: 'Cannon', count: 1, points: 0 },
                { name: 'Rifle', count: 1, points: 0 },
              ],
            }
          : one,
      ),
      turret,
    ]
    const models = unit.models.map((model) => ({
      ...model,
      fixed: [
        { name: 'Cannon', count: 1 },
        { name: 'Rifle', count: 0 },
      ],
      rows: [...model.rows, ...turret.options.map((offered) => ({ name: offered.name, choiceKey: turret.key, optionId: offered.id }))],
    }))

    expect(viewedWeapons({ ...unit, models, choices }, profiles, equipped('Cannon', 'Flamer')).slotOf('Cannon')).toBeUndefined()
  })

  it('says no place before a weapon the model also carries as another record of the same name', () => {
    const { unit } = read(vsFirstFielding(definitions, 'host.tank'), 1)
    // Two separate cannons, and a hull swap for one of them.
    const models = unit.models.map((model) => ({ ...model, fixed: [{ name: 'Cannon' }, { name: 'Cannon' }] }))

    expect(viewedWeapons({ ...unit, models }, profiles, equipped('Cannon')).slotOf('Cannon')).toBeUndefined()
  })

  it('says no place before a weapon no box touches', () => {
    const { unit } = read(vsFirstFielding(definitions, 'host.tank'), 1)
    const models = unit.models.map((model) => ({ ...model, fixed: [...model.fixed, { name: 'Rifle' }] }))

    expect(viewedWeapons({ ...unit, models }, profiles, equipped('Cannon', 'Rifle')).slotOf('Rifle')).toBeUndefined()
  })

  it('says the place of a labelled box before a default weapon it can replace', () => {
    const { unit } = read(vsFirstFielding(definitions, 'host.tank'), 1)

    expect(viewedWeapons(unit, profiles, equipped('Cannon')).slotOf('Cannon')).toBe('Hull weapon')
  })

  it('says nothing more for a choice without a label', () => {
    const { unit, captions } = read(
      vsWithChoice(definitions, vsFirstFielding(definitions, 'host.squad'), 'host.squad.sergeant-rifle', { 'host.sword': 1 }),
      5,
    )

    expect(captions).toEqual([
      [undefined, 'One of these'],
      [undefined, 'One of these each · up to 1'],
    ])
    expect(viewedWeapons(unit, profiles, equipped('Rifle', 'Sword')).slotOf('Sword')).toBeUndefined()
  })
})

it('shows an equipped enhancement weapon outside the model loadout without repeating its other weapons', () => {
  const model: LoadoutModel = {
    name: 'Captain',
    fixed: [{ name: 'Heavy Bolt Pistol' }],
    members: [{ id: 'captain', choiceKey: null, baseCount: 1 }],
    rows: [{ name: 'Master-crafted Power Weapon', choiceKey: 'melee', optionId: 'power-weapon' }],
  }
  expect(
    unmodeledGrantedWeapons(
      [
        weapon('Heavy Bolt Pistol', 'Ranged Weapons'),
        weapon('Master-crafted Power Weapon', 'Melee Weapons'),
        weapon("Imperium's Sword", 'Melee Weapons'),
        weapon('Particle beamer', 'Ranged Weapons'),
      ],
      [model],
      [
        choice([{ ...option('sword', 1, 1), name: "Imperium's Sword", pieceCounts: [{ name: "Imperium's Sword", count: 1 }] }], 1, true),
      ].map((entry) => ({ ...entry, kind: 'enhancement' as const })),
    ).map((profile) => profile.name),
  ).toEqual(["Imperium's Sword"])
})

describe('loadout instructions', () => {
  const carried = ['Rifle', 'Blade', 'Cannon', 'Plasma gun', 'Meltagun', 'Icon'].map((name) => ({ name }))
  const trooper: LoadoutModel = { name: 'Trooper', fixed: carried, members: [], rows: [] }
  const unit = { choices: [], models: 5 }
  const leader: LoadoutModel = { ...trooper, name: 'Leader' }
  const offer = (choices: string[], carrier?: string) => ({ choose: { min: 0, max: 1 }, choices, ...(carrier ? { carrier } : {}) })

  it('uses the option for the complete pair rather than another sharing its blade', () => {
    const pair = offer(['Rifle and Blade'])
    expect(
      loadoutInstructions(
        { name: 'Rifle and Blade', pieces: ['Rifle', 'Blade'] },
        trooper,
        [trooper],
        [pair, offer(['Cannon and Blade'])],
        unit,
      ),
    ).toEqual([pair])
  })

  it('keeps a leader option off the same weapon offered to ordinary troops', () => {
    const troops = offer(['Plasma gun', 'Meltagun'], 'Trooper')
    expect(
      loadoutInstructions({ name: 'Plasma gun' }, trooper, [trooper, leader], [offer(['Plasma gun'], 'Leader'), troops], unit),
    ).toEqual([troops])
  })

  it('shows a leader option on the leader', () => {
    const own = offer(['Plasma gun'], 'Leader')
    expect(loadoutInstructions({ name: 'Plasma gun' }, leader, [trooper, leader], [own, offer(['Plasma gun'], 'Trooper')], unit)).toEqual([
      own,
    ])
  })

  it('matches a wargear ability with a source suffix', () => {
    const icon = offer(['Icon (Aura)'])
    expect(loadoutInstructions({ name: 'Rifle and Icon', pieces: ['Rifle', 'Icon'] }, trooper, [trooper], [icon], unit)).toEqual([icon])
  })

  it('hides an option offering a piece no stepper of the unit offers', () => {
    expect(loadoutInstructions({ name: 'Plasma gun' }, trooper, [trooper], [offer(['Plasma gun', 'Lascannon'])], unit)).toEqual([])
  })

  it('hides an option replacing a piece the model does not carry', () => {
    expect(
      loadoutInstructions({ name: 'Plasma gun' }, trooper, [trooper], [{ ...offer(['Plasma gun']), replaces: [['Bolter', 1]] }], unit),
    ).toEqual([])
  })

  it('hides an option whose cap its steppers cannot reach', () => {
    const gun = option('plasma', 0, 1)
    const row = { name: 'Plasma gun', choiceKey: 'weapons', optionId: 'plasma' }
    const armed: LoadoutModel = { ...trooper, rows: [row] }
    const capped = { ...offer(['Plasma gun']), caps: [{ choices: ['Plasma gun'], max: 1, perModels: 5 }] }
    expect(
      loadoutInstructions(row, armed, [armed], [capped], {
        choices: [{ ...choice([{ ...gun, name: 'Plasma gun' }], 2), key: 'weapons' }],
        models: 10,
      }),
    ).toEqual([])
  })
})

it('states a row’s choice from its own steppers’ options', () => {
  const row = { name: 'Flamer', choiceKey: 'group', optionId: 'flamer' }
  const model: LoadoutModel = { name: 'Neophyte', fixed: [], members: [], rows: [row] }
  const weapons = choice(
    [
      { ...option('flamer', 0, 1), name: 'Flamer' },
      { ...option('webber', 0, 1), name: 'Webber' },
    ],
    2,
  )
  expect(catalogueInstruction(row, model, [weapons])).toBe('Neophyte can take Flamer or Webber.')
})

it('does not remove a mandatory copy while allowing an additional copy', () => {
  const gauntlet = { ...option('gauntlet', 1, 2), min: 1 }
  const handlers = spreadHandlers(choice([gauntlet], 2))

  expect(handlers.less(gauntlet)).toBeUndefined()
  expect(handlers.more(gauntlet)?.({ gauntlet: 1 })).toEqual({ gauntlet: 2 })
})

it('applies pending draft counts without replacing untouched evaluated counts', () => {
  const group = choice([option('blaster', 8, 10), option('carbine', 2, 10), option('special', 0, 1)], 10)

  expect(withDraftSpreadCounts([group], { group: { blaster: 7, carbine: 3 } })[0]?.options.map(({ count }) => count)).toEqual([7, 3, 0])
})

it('keeps only spread groups changed since the evaluated result', () => {
  const evaluated = { weapons: { blaster: 8, carbine: 2 }, settled: { invalid: 3 } }
  const current = { weapons: { blaster: 7, carbine: 3 }, settled: { invalid: 3 } }

  expect(changedDraftSpreadCounts(current, evaluated)).toEqual({ weapons: current.weapons })
})

describe('matching a wargear name to what describes it', () => {
  it('reads a parenthesised mode as the same weapon', () => {
    expect(sameWargear('Staff of light', 'Staff of light (Melee)')).toBe(true)
    expect(sameWargear('Staff of light (Ranged)', 'Staff of light (Melee)')).toBe(true)
  })

  it.each([
    ['➤ Bellicatus missile array - Frag', 'Bellicatus missile array (Icarus)'],
    ['➤ Plasma pistol - Supercharge', 'Plasma pistol (Standard)'],
  ])('reads marked and parenthesised modes as the same weapon', (marked, parenthesised) => {
    expect(sameWargear(marked, parenthesised)).toBe(true)
  })

  it('keeps two different weapons apart', () => {
    expect(sameWargear('Gauss flayer', 'Gauss reaper')).toBe(false)
  })

  it('matches straight and curly apostrophes', () => {
    expect(sameWargear("Dragon's Breath Flamer", 'Dragon’s breath flamer')).toBe(true)
  })

  it('keeps marked profiles of different weapons apart', () => {
    expect(sameWargear('➤ Bellicatus missile array - Frag', 'Multi-melta (Melta)')).toBe(false)
  })

  it('matches a profile named after the option, with or without a mode', () => {
    expect(optionNameMatches('Bolt rifle', 'Bolt rifle')).toBe(true)
    expect(optionNameMatches('Bolt rifle', 'Bolt rifle (Heavy)')).toBe(true)
    expect(optionNameMatches('Bolt rifle', 'Bolt pistol')).toBe(false)
  })

  it('matches a profile the option pairs with something else', () => {
    expect(optionNameMatches('Chainsword and bolt pistol', 'Chainsword')).toBe(true)
  })

  it('matches spacing differences between an option and its profile', () => {
    expect(optionNameMatches('Veteran w/ Black Shield blades', 'Blackshield blades')).toBe(true)
  })

  it('matches a marked, hyphen-separated mode such as a missile launcher prints', () => {
    expect(optionNameMatches('Missile Launcher', '➤ Missile Launcher - Frag')).toBe(true)
    expect(optionNameMatches('Missile Launcher', '➤ Missile Launcher - Krak')).toBe(true)
    expect(optionNameMatches('Missile Launcher', '➤ Multi-melta - Melta')).toBe(false)
  })

  it('matches marked modes of one weapon in a combined option', () => {
    expect(optionNameMatches('Cyclone Missile Launcher & Storm Bolter', '➤ Cyclone missile launcher - frag')).toBe(true)
    expect(optionNameMatches('Cyclone Missile Launcher & Storm Bolter', '➤ Cyclone missile launcher - krak')).toBe(true)
  })

  it('finds the selected weapons nested inside a composite option', () => {
    const profiles = [
      weapon('Bolt pistol', 'Ranged Weapons'),
      weapon('Master-crafted bolter', 'Ranged Weapons'),
      weapon('Close combat weapon', 'Melee Weapons'),
    ]

    expect(
      weaponProfilesFor(
        {
          name: 'Bolt Pistol, Master-crafted Bolter, Melee Weapon',
          pieces: ['Bolt pistol', 'Master-crafted bolter', 'Close combat weapon'],
        },
        profiles,
      ).map((profile) => profile.name),
    ).toEqual(['Bolt pistol', 'Master-crafted bolter', 'Close combat weapon'])
  })

  it('finds the profile of wargear VS Data spells apart from the datasheet', () => {
    expect(
      weaponProfilesFor({ name: 'Astareus Las-ripper' }, [weapon('Astraeus las-ripper', 'Ranged Weapons')]).map((profile) => profile.name),
    ).toEqual(['Astraeus las-ripper'])
  })

  it('finds the profile of wargear VS Data spells with a Unicode hyphen', () => {
    expect(
      weaponProfilesFor({ name: 'Sentry hot\u2010shot volley gun' }, [weapon('Sentry hot-shot volley gun', 'Ranged Weapons')]).map(
        (profile) => profile.name,
      ),
    ).toEqual(['Sentry hot-shot volley gun'])
  })

  it('keeps the single fist profile out of a bundle containing dual fists', () => {
    expect(
      weaponProfilesFor({ name: 'Dual Caestus Fists + 2 Projectors', pieces: ['Dual Caestus Fists', 'Projectors'] }, [
        weapon('Dual Caestus Fists', 'Melee Weapons'),
        weapon('Caestus Fist', 'Melee Weapons'),
        weapon('Projectors', 'Ranged Weapons'),
      ]).map((profile) => profile.name),
    ).toEqual(['Dual Caestus Fists', 'Projectors'])
  })

  it('keeps a shorter weapon whose name sits inside the option out of it', () => {
    expect(
      weaponProfilesFor({ name: 'Heavy Onslaught Gatling Cannon' }, [
        weapon('Heavy Onslaught Gatling Cannon', 'Ranged Weapons'),
        weapon('Onslaught gatling cannon', 'Ranged Weapons'),
      ]).map((profile) => profile.name),
    ).toEqual(['Heavy Onslaught Gatling Cannon'])
  })

  it('keeps a shorter weapon the option also names on its own', () => {
    expect(
      weaponProfilesFor({ name: 'Heavy bolter and bolter' }, [
        weapon('Heavy bolter', 'Ranged Weapons'),
        weapon('Bolter', 'Ranged Weapons'),
      ]).map((profile) => profile.name),
    ).toEqual(['Heavy bolter', 'Bolter'])
  })

  it('keeps marked and unmarked firing modes on structured equipment', () => {
    expect(
      weaponProfilesFor({ name: 'Launcher and Blade', pieces: ['Launcher', 'Blade'] }, [
        weapon('➤ Launcher - Frag', 'Ranged Weapons'),
        weapon('Launcher - Krak', 'Ranged Weapons'),
        weapon('Blade', 'Melee Weapons'),
      ]).map((profile) => profile.name),
    ).toEqual(['➤ Launcher - Frag', 'Launcher - Krak', 'Blade'])
  })

  it.each([undefined, ['Melta Rifle']])('shows both Melta Rifle profiles with equipment pieces %s', (pieces) => {
    expect(
      weaponProfilesFor({ name: 'Melta Rifle', pieces }, [
        { ...weapon('➤ Melta Rifle', 'Ranged Weapons'), equipmentName: 'Melta Rifle' },
        { ...weapon('➤ Melta Rifle HUNTER:Monster/Vehicle', 'Ranged Weapons'), equipmentName: 'Melta Rifle' },
        { ...weapon('➤ Multi-melta HUNTER:Monster/Vehicle', 'Ranged Weapons'), equipmentName: 'Multi-melta' },
      ]).map((profile) => profile.name),
    ).toEqual(['➤ Melta Rifle', '➤ Melta Rifle HUNTER:Monster/Vehicle'])
  })

  it('matches an unrelated profile name through its equipment owner', () => {
    expect(
      weaponProfilesFor({ name: 'Rifle', pieces: ['Rifle'] }, [
        { ...weapon('Special target', 'Ranged Weapons'), equipmentName: 'Rifle' },
        { ...weapon('Other mode', 'Ranged Weapons'), equipmentName: 'Other weapon' },
      ]).map((profile) => profile.name),
    ).toEqual(['Special target'])
  })

  it('keeps bundle profiles in equipment order when the available profiles change order', () => {
    expect(
      weaponProfilesFor({ name: 'Cannon and Fist and Projector', pieces: ['Cannon', 'Fist', 'Projector'] }, [
        weapon('Projector', 'Ranged Weapons'),
        weapon('Fist', 'Melee Weapons'),
        weapon('Cannon', 'Ranged Weapons'),
      ]).map((profile) => profile.name),
    ).toEqual(['Cannon', 'Fist', 'Projector'])
  })

  it('collapses equivalent profiles whose names differ only in presentation', () => {
    const profiles = [
      { ...weapon('Storm Bolter', 'Ranged Weapons'), id: 'sergeant', values: [{ name: 'BS', value: '3+' }] },
      { ...weapon('Storm bolter', 'Ranged Weapons'), id: 'terminator', values: [{ name: 'BS', value: '3+' }] },
    ]

    expect(uniqueWeaponProfiles(profiles).map(({ id }) => id)).toEqual(['sergeant'])
  })

  it('totals the same weapon carried by different kinds of model', () => {
    const profiles = [
      { ...weapon('Galvanic rifle', 'Ranged Weapons'), id: 'alpha', count: 1 },
      { ...weapon('Galvanic rifle', 'Ranged Weapons'), id: 'ranger', count: 7 },
    ]

    expect(weaponTotals(profiles).map(({ count }) => count)).toEqual([8])
  })

  it('preserves genuinely different profiles of the same weapon', () => {
    const profiles = [
      { ...weapon('Storm Bolter', 'Ranged Weapons'), id: 'standard', values: [{ name: 'BS', value: '3+' }] },
      { ...weapon('Storm bolter', 'Ranged Weapons'), id: 'improved', values: [{ name: 'BS', value: '2+' }] },
    ]

    expect(uniqueWeaponProfiles(profiles).map(({ id }) => id)).toEqual(['standard', 'improved'])
  })
})

describe('reading model-card rows', () => {
  const owner = { id: 'terminator', name: 'Terminator', profile: 'Terminator' }
  const group = (key: string, chosen: string, ...options: LoadoutChoice['options']): LoadoutChoice => ({
    key,
    name: key,
    chosen,
    optional: false,
    carried: false,
    room: 1,
    uniform: false,
    owner,
    options,
  })

  it('adds the counts of same-named rows from separate choices', () => {
    const row = {
      name: 'Accursed weapon',
      choiceKey: 'left',
      optionId: 'left-weapon',
      alternatives: [{ choiceKey: 'right', optionId: 'right-weapon' }],
    }
    const choices = [
      group('left', 'left-weapon', option('left-weapon', 1, 1)),
      group('right', 'right-weapon', option('right-weapon', 1, 1)),
    ]

    expect(loadoutRowCount(row, choices)).toBe(2)
  })

  it('replaces only a composite option that contains the requested weapon', () => {
    const stormBolter = { name: 'Storm Bolter', choiceKey: 'guns', optionId: 'storm-bolter' }
    const chainfist = { name: 'Chainfist', choiceKey: 'fists', optionId: 'chainfist' }
    const cyclone = {
      name: 'Cyclone Missile Launcher & Storm Bolter',
      choiceKey: 'heavy',
      optionId: 'cyclone',
      pieces: ['Cyclone missile launcher', 'Storm bolter'],
    }
    const model: LoadoutModel = {
      name: 'Terminator',
      fixed: [],
      members: [],
      rows: [stormBolter, chainfist, cyclone],
    }
    const choices = [
      group('guns', 'storm-bolter', option('storm-bolter', 3, 5)),
      group('fists', 'power-fist', option('power-fist', 4, 5), option('chainfist', 0, 5)),
      group('heavy', 'cyclone', option('cyclone', 1, 1)),
    ]

    expect(replacementChoice(stormBolter, model, choices, 5)?.key).toBe('heavy')
    expect(replacementChoice(chainfist, model, choices, 5)).toBeNull()
  })

  it('removes optional choices and model-specific composite replacements', () => {
    const selected = option('cyclone', 1, 1)

    expect(choiceRemoval({ ...group('heavy', 'cyclone', selected), optional: true }, selected, false)).toBe('')
    expect(choiceRemoval(group('heavy', 'cyclone', selected), selected, true)).toBe('')
    expect(choiceRemoval(group('fist', 'power-fist', selected), selected, false)).toBeNull()
  })

  it('allows one full-pool replacement without exceeding the resulting maximum', () => {
    const donor = { choice: group('guns', 'rifle', option('rifle', 1, 1)), option: option('rifle', 1, 1) }
    const special = { ...option('special', 0, 0), replacements: [{ choiceKey: 'guns', optionId: 'rifle' }] }

    expect(canAddPooledOption(special, donor)).toBe(true)
    expect(canAddPooledOption(option('special', 1, 1), donor)).toBe(false)
    expect(canAddPooledOption(special)).toBe(false)
  })
})

describe('ordering the rows on a model card', () => {
  const weapons = [
    weapon('Bolt carbine', 'Ranged Weapons'),
    weapon('Combat knife', 'Melee Weapons'),
    weapon('Combi-weapon', 'Ranged Weapons'),
    weapon('Combi-weapon', 'Melee Weapons'),
  ]

  it('puts everything shot with before everything swung with', () => {
    const rows = [{ name: 'Combat knife' }, { name: 'Bolt carbine' }]
    expect(ordered(rows, weapons, (entry) => entry.name).map((entry) => entry.name)).toEqual(['Bolt carbine', 'Combat knife'])
  })

  it('keeps a combi-weapon among the guns even though it also fights', () => {
    const rows = [{ name: 'Combat knife' }, { name: 'Combi-weapon' }]
    expect(ordered(rows, weapons, (entry) => entry.name).map((entry) => entry.name)).toEqual(['Combi-weapon', 'Combat knife'])
  })

  it('keeps a cluster together, in the place its first entry earns', () => {
    const rows = [{ name: 'Bolt carbine' }, { name: 'Plasma pistol' }, { name: 'Combat knife' }]
    const clusterOf = (entry: { name: string }) => (entry.name === 'Combat knife' ? 'wargear:Bolt carbine' : `wargear:${entry.name}`)
    // The knife travels with the carbine it is traded for, ahead of the pistol.
    expect(ordered(rows, [...weapons, weapon('Plasma pistol', 'Ranged Weapons')], clusterOf).map((entry) => entry.name)).toEqual([
      'Bolt carbine',
      'Combat knife',
      'Plasma pistol',
    ])
  })
})

describe('ordering the questions the unit answers as a whole', () => {
  const weapons = [
    weapon('Overlord\u2019s blade', 'Melee Weapons'),
    weapon('Tachyon arrow', 'Ranged Weapons'),
    weapon('Hyperphase sword', 'Melee Weapons'),
  ]
  const group = (name: string, ...carried: string[]) => ({ name, options: carried.map((held) => ({ name: held })) })

  it('asks what the unit fights with before what else it carries', () => {
    const choices = [group('Wargear', 'Resurrection orb'), group('Weapons', 'Overlord\u2019s blade', 'Tachyon arrow')]
    expect(orderedChoices(choices, weapons).map((entry) => entry.name)).toEqual(['Weapons', 'Wargear'])
  })

  it('keeps guns ahead of blades, and leaves the rest as the datasheet has them', () => {
    const choices = [
      group('Melee', 'Hyperphase sword'),
      group('Relic', 'Veil of darkness'),
      group('Ranged', 'Tachyon arrow'),
      group('Trinket', 'Phylactery'),
    ]
    expect(orderedChoices(choices, weapons).map((entry) => entry.name)).toEqual(['Ranged', 'Melee', 'Relic', 'Trinket'])
  })

  it('counts a group as weapons when any option in it has a profile', () => {
    // The point of most such groups is that one option is a gun and the other is not.
    const choices = [group('Wargear', 'Resurrection orb'), group('Arm', 'Tachyon arrow', 'Nothing at all')]
    expect(orderedChoices(choices, weapons).map((entry) => entry.name)).toEqual(['Arm', 'Wargear'])
  })
})

describe('a group the whole squad answers at once', () => {
  it('hands every model the option that was picked', () => {
    const group = choice([option('gauss', 5, 5), option('tesla', 0, 5)], 5)
    expect(wholeSquadTakes(group, 'tesla')).toEqual({ gauss: 0, tesla: 5 })
    expect(wholeSquadTakes(group, 'gauss')).toEqual({ gauss: 5, tesla: 0 })
  })
})

describe('dividing a group between its options', () => {
  const held = (group: LoadoutChoice) => Object.fromEntries(group.options.map((entry) => [entry.id, entry.count]))

  it('fills the spare room before asking a sibling for anything', () => {
    const group = choice([option('blaster', 3, 10), option('carbine', 0, 10)], 5)
    expect(spreadHandlers(group).more(group.options[1]!)?.(held(group))).toEqual({ carbine: 1 })
  })

  it('takes from whichever sibling has the most once the group is full', () => {
    const group = choice([option('blaster', 8, 10), option('carbine', 2, 10)], 10)
    expect(spreadHandlers(group).more(group.options[1]!)?.(held(group))).toEqual({ carbine: 3, blaster: 7 })
  })

  it("takes from the group's default before replacing another specialist", () => {
    const boltgun = { ...option('boltgun', 1, 4), default: true }
    const heavy = option('heavy', 2, 2)
    const spewer = option('spewer', 0, 1)
    const group = choice([heavy, boltgun, spewer], 3)

    expect(spreadHandlers(group).more(spewer)?.(held(group))).toEqual({ spewer: 1, boltgun: 0 })
    expect([heavy, boltgun].toSorted(donorPriority)[0]).toBe(boltgun)
  })

  it('takes from a minimum that the catalogue changes for its sibling', () => {
    const regular = { ...option('regular', 4, 9), min: 4, mutableMin: true }
    const group = choice([regular, option('specialist', 0, 2)], 4)

    expect(spreadHandlers(group).more(group.options[1]!)?.(held(group))).toEqual({ specialist: 1, regular: 3 })
  })

  it('does not take a mutable minimum below zero on a later press', () => {
    const regular = { ...option('regular', 1, 9), min: 4, mutableMin: true }
    const group = choice([regular, option('specialist', 0, 2)], 1)
    const more = spreadHandlers(group).more(group.options[1]!)
    const first = more?.(held(group))

    expect(more?.({ ...held(group), ...first })).toBeNull()
  })

  it("refuses to exceed an option's own cap", () => {
    const group = choice([option('blaster', 9, 10), option('special', 1, 1)], 10)
    expect(spreadHandlers(group).more(group.options[1]!)).toBeUndefined()
  })

  it('hands a freed place to a sibling still under its cap', () => {
    const group = choice([option('blaster', 9, 10), option('special', 1, 1)], 10)
    expect(spreadHandlers(group).less(group.options[1]!)?.(held(group))).toEqual({ special: 0, blaster: 10 })
  })

  it('refuses to empty an option when no sibling can take its place', () => {
    const group = choice([option('blaster', 9, 9), option('special', 1, 1)], 10)
    expect(spreadHandlers(group).less(group.options[1]!)).toBeUndefined()
  })

  it('simply removes one when the group may hold fewer', () => {
    const group = choice([option('blaster', 9, 10), option('special', 1, 1)], 10, true)
    expect(spreadHandlers(group).less(group.options[1]!)?.(held(group))).toEqual({ special: 0 })
  })

  it('has nothing to remove from an empty option', () => {
    const group = choice([option('blaster', 10, 10), option('special', 0, 1)], 10)
    expect(spreadHandlers(group).less(group.options[1]!)).toBeUndefined()
  })

  it('folds a second press against the first without a new priced answer', () => {
    const group = choice([option('blaster', 3, 3), option('carbine', 0, 3)], 3)
    const more = spreadHandlers(group).more(group.options[1]!)
    const first = more?.(held(group))

    expect(more?.({ ...held(group), ...first })).toEqual({ carbine: 2, blaster: 1 })
  })

  it('offers no add that the counts the pick saved would refuse', () => {
    const group = choice([option('blaster', 3, 3), option('carbine', 0, 1)], 3)
    expect(spreadHandlers(group, { blaster: 2, carbine: 1 }).more(group.options[1]!)).toBeUndefined()
  })

  it('folds against the built counts once the saved ones overflow the group', () => {
    const group = choice([option('lasgun', 0, 2), option('plasma', 1, 1), option('melta', 1, 1)], 2)
    expect(pressedCounts(group, { lasgun: 2, plasma: 1, melta: 1 })).toEqual({ lasgun: 0, plasma: 1, melta: 1 })
  })

  it('turns a pooled result into the same change against newer counts', () => {
    const group = choice([option('blaster', 3, 3), option('carbine', 0, 3)], 3)
    const update = relativeSpread(group, { blaster: 2, carbine: 1 })

    expect(update({ blaster: 2, carbine: 1 })).toEqual({ blaster: 1, carbine: 2 })
  })

  it('lets an option already over a cap its sibling lowered give up a model', () => {
    const group = choice([option('pistol', 8, 0), option('shield', 1, 9)], 9)
    const update = relativeSpread(group, { pistol: 7, shield: 2 })

    expect(update({ pistol: 8, shield: 1 })).toEqual({ pistol: 7, shield: 2 })
  })

  describe('applying a press across a squad and a group nested under it', () => {
    const squad = { ...choice([{ ...option('boltgun', 3, 3), default: true }], 3), key: 'squad' }
    const special = { ...choice([option('melta', 1, 2)], 2, true), key: 'squad/special' }
    const updates = (change: [string, Record<string, number>][]) =>
      Object.fromEntries(poolChangeUpdates(change, [squad, special]).map(([key, update]) => [key, update({ boltgun: 3, melta: 1 })]))

    it('lets the squad take back a body its nested specialist freed beyond the cap it was priced with', () => {
      expect(
        updates([
          ['squad/special', { melta: 0 }],
          ['squad', { boltgun: 4 }],
        ]).squad,
      ).toEqual({ boltgun: 4 })
    })

    it('keeps the priced cap when nothing nested was freed', () => {
      expect(updates([['squad', { boltgun: 4 }]]).squad).toBeNull()
    })
  })
})

describe('putting a weapon down on a model card', () => {
  const card = (rows: LoadoutModel['rows'], members: LoadoutModel['members'] = []): LoadoutModel => ({
    name: 'Card',
    fixed: [],
    members,
    rows,
  })
  const rowFor = (id: string, name = id) => ({ name, choiceKey: 'group', optionId: id })

  it('replaces a melee loadout with a ranged pairing from the same choice', () => {
    const group = { ...choice([option('axe', 1, 2), option('pair', 0, 2)], 2), carried: true }
    const model = card(
      [rowFor('axe'), { ...rowFor('pair'), pieces: ['Rifle', 'Blade'] }],
      [{ id: 'leader', choiceKey: null, baseCount: 1 }],
    )
    expect(poolHandlers(model, [group], [weapon('axe', 'Melee Weapons'), weapon('Rifle', 'Ranged Weapons')]).spend(model.rows[1]!)).toEqual(
      [['group', { axe: 0, pair: 1 }]],
    )
  })

  it('takes nothing from another option a VS Data unit carries on the same models', () => {
    const cannon = { ...choice([option('culverin', 3, 3)], 3, true), key: 'cannon', ownSlot: true as const }
    const blaster = { ...choice([option('cognis', 0, 3)], 3, true), key: 'blaster', ownSlot: true as const }
    const model = card(
      [
        { name: 'culverin', choiceKey: 'cannon', optionId: 'culverin' },
        { name: 'cognis', choiceKey: 'blaster', optionId: 'cognis' },
      ],
      [{ id: 'destroyer', choiceKey: null, baseCount: 3 }],
    )
    const weapons = [weapon('culverin', 'Ranged Weapons'), weapon('cognis', 'Ranged Weapons')]
    expect(poolHandlers(model, [cannon, blaster], weapons).spend(model.rows[1]!)).toEqual([['blaster', { cognis: 1 }]])
  })

  it('leaves the squad an ordinary model where the group holds nothing but specialists', () => {
    const group = choice([option('meltagun', 1, 2), option('plasma', 1, 2), option('belcher', 0, 2)], 2, true)
    const model = card([rowFor('meltagun'), rowFor('plasma'), rowFor('belcher')])

    expect(poolHandlers(model, [group], []).free(model.rows[0]!)).toEqual([['group', { meltagun: 0 }]])
  })

  it('hands the freed place back to the loadout the squad starts with', () => {
    const rifle = { ...option('rifle', 2, 3), default: true }
    const group = choice([rifle, option('melta', 1, 1)], 3, true)
    const model = card([rowFor('rifle'), rowFor('melta')])

    expect(poolHandlers(model, [group], []).free(model.rows[1]!)).toEqual([['group', { melta: 0, rifle: 3 }]])
  })

  it('hands the freed place to a sibling where the group has to stay full', () => {
    const group = choice([option('ordinary', 2, 3), option('special', 1, 3)], 3)
    const model = card([rowFor('ordinary'), rowFor('special')])

    expect(poolHandlers(model, [group], []).free(model.rows[1]!)).toEqual([['group', { special: 0, ordinary: 3 }]])
  })

  it('has nothing to put down on an empty row', () => {
    const group = choice([option('meltagun', 0, 2), option('plasma', 1, 2)], 2, true)
    const model = card([rowFor('meltagun'), rowFor('plasma')])

    expect(poolHandlers(model, [group], []).free(model.rows[0]!)).toBeNull()
  })

  it('counts the models a card stands for from the choices its members point at', () => {
    const group = choice([option('meltagun', 1, 2), option('plasma', 1, 2)], 2, true)
    const model = card(
      [rowFor('meltagun'), rowFor('plasma')],
      [
        { id: 'meltagun', choiceKey: 'group', baseCount: 0 },
        { id: 'plasma', choiceKey: 'group', baseCount: 0 },
      ],
    )

    expect(modelCount(model, [group])).toBe(2)
  })

  it('counts a fixed weapon once for each copy its models carry', () => {
    const group = choice([option('single', 3, 3), option('twin', 1, 1)], 4)
    const model = card(
      [],
      [
        { id: 'single', choiceKey: 'group', baseCount: 0 },
        { id: 'twin', choiceKey: 'group', baseCount: 0 },
      ],
    )

    expect(loadoutFixedCount(model, { name: 'Hand flamer', each: { twin: 2 } }, [group])).toBe(5)
  })

  it('changes one factored weapon choice without changing the other', () => {
    const variants = [
      { ...option('claws-beamer', 0, 3), name: 'Wraith w/ claws and beamer', pieces: ['Vicious claws', 'Transdimensional beamer'] },
      { ...option('claws-caster', 0, 3), name: 'Wraith w/ claws and particle caster', pieces: ['Vicious claws', 'Particle caster'] },
      { ...option('claws', 0, 3), name: 'Wraith w/ claws', pieces: ['Vicious claws'], default: true },
      { ...option('coils', 1, 3), name: 'Wraith w/ coils', pieces: ['Whip coils'] },
      { ...option('coils-beamer', 0, 3), name: 'Wraith w/ coils and beamer', pieces: ['Whip coils', 'Transdimensional beamer'] },
      { ...option('coils-caster', 2, 3), name: 'Wraith w/ coils and particle caster', pieces: ['Whip coils', 'Particle caster'] },
    ]
    const group = { ...choice(variants, 3), key: 'models' }
    const row = (name: string, ...ids: string[]) => ({
      name,
      choiceKey: 'models',
      optionId: ids[0]!,
      alternatives: ids.slice(1).map((optionId) => ({ choiceKey: 'models', optionId })),
    })
    const model = card(
      [
        row('Vicious claws', 'claws-beamer', 'claws-caster', 'claws'),
        row('Transdimensional beamer', 'claws-beamer', 'coils-beamer'),
        row('Particle caster', 'claws-caster', 'coils-caster'),
        row('Whip coils', 'coils', 'coils-beamer', 'coils-caster'),
      ],
      variants.map((variant) => ({ id: variant.id, choiceKey: 'models', baseCount: 0 })),
    )
    const handlers = poolHandlers(model, [group], [])

    expect(handlers.spend(model.rows[1]!)).toEqual([['models', { 'coils-beamer': 1, coils: 0 }]])
    expect(handlers.free(model.rows[2]!)).toEqual([['models', { 'coils-caster': 1, coils: 2 }]])
    expect(handlers.spend(model.rows[0]!)).toEqual([['models', { 'claws-caster': 1, 'coils-caster': 1 }]])
  })
})

describe('a specialist card whose squadmates stand on another card', () => {
  // A Tempestus Command Squad files its armed Scions apart from the standard bearer and
  // vox-caster, so the body a standard bearer needs is on the Scions' card.
  const scions: LoadoutChoice = {
    ...choice(
      [
        { ...option('scion', 4, 4), default: true, pieces: ['Hot-shot lasgun'] },
        { ...option('standard', 0, 1), pieces: ['Regimental standard', 'Hot-shot lasgun'] },
        { ...option('vox', 0, 1), pieces: ['Master vox', 'Hot-shot laspistol'] },
      ],
      4,
    ),
    key: 'scions',
  }
  const model: LoadoutModel = {
    name: 'Tempestus Scion',
    fixed: [],
    members: [
      { id: 'standard', choiceKey: 'scions', baseCount: 0 },
      { id: 'vox', choiceKey: 'scions', baseCount: 0 },
    ],
    rows: [
      { name: 'Regimental standard and Hot-shot lasgun', choiceKey: 'scions', optionId: 'standard' },
      { name: 'Master vox and Hot-shot laspistol', choiceKey: 'scions', optionId: 'vox' },
    ],
  }

  it('takes the body from the default model of the group', () => {
    expect(poolHandlers(model, [scions], []).spend(model.rows[0]!)).toEqual([['scions', { standard: 1, scion: 3 }]])
  })
})

describe('a weapon that brings its model into the squad', () => {
  type Counts = Record<string, number>
  const held = (group: LoadoutChoice) => group.options.reduce((total, entry) => total + entry.count, 0)
  const armed = (id: string, count: number, max: number, pieces: string[], isDefault = false) => ({
    ...option(id, count, max),
    pieces,
    ...(isDefault ? { default: true } : {}),
  })
  const countsOf = (group: LoadoutChoice) => Object.fromEntries(group.options.map((entry) => [entry.id, entry.count]))
  /** The counts every group holds once a press is saved, which is what the next press reads. */
  const saved = (choices: readonly LoadoutChoice[], change: ReturnType<ReturnType<typeof poolHandlers>['spend']>) =>
    choices.map((group) => {
      const counts: Counts | undefined = change?.find(([key]) => key === group.key)?.[1]
      return counts
        ? {
            ...group,
            options: group.options.map((entry) => (Object.hasOwn(counts, entry.id) ? { ...entry, count: counts[entry.id]! } : entry)),
          }
        : group
    })

  describe('a scout squad arming the carrier its heavy weapon needs', () => {
    const squad: LoadoutChoice = {
      ...choice(
        [
          armed('boltgun', 4, 4, ['Boltgun'], true),
          armed('shotgun', 0, 4, ['Astartes Shotgun']),
          armed('knife', 0, 4, ['Combat Knife']),
          armed('heavy', 0, 1, ['Heavy Bolter']),
          armed('sniper', 0, 1, ['Scout Sniper Rifle']),
        ],
        4,
      ),
      key: 'scouts',
    }
    const heavyWeapon: LoadoutChoice = {
      ...choice([option('bolter', 0, 1), option('missile', 0, 1)], 1),
      key: 'scouts/heavy/weapon',
      carried: true,
      owner: { id: 'heavy', name: 'Scout w/ Heavy Weapon', profile: null },
    }
    const row = (name: string, choiceKey: string, optionId: string) => ({ name, choiceKey, optionId })
    const model: LoadoutModel = {
      name: 'Scout Squad',
      fixed: [],
      members: squad.options.map((entry) => ({ id: entry.id, choiceKey: 'scouts', baseCount: 0 })),
      rows: [
        row('Boltgun', 'scouts', 'boltgun'),
        row('Astartes Shotgun', 'scouts', 'shotgun'),
        row('Combat Knife', 'scouts', 'knife'),
        row('Heavy Bolter', heavyWeapon.key, 'bolter'),
        row('Missile Launcher', heavyWeapon.key, 'missile'),
        row('Scout Sniper Rifle', 'scouts', 'sniper'),
      ],
    }
    const weapons = [
      weapon('Boltgun', 'Ranged Weapons'),
      weapon('Astartes Shotgun', 'Ranged Weapons'),
      weapon('Combat Knife', 'Melee Weapons'),
      weapon('Heavy Bolter', 'Ranged Weapons'),
      weapon('Missile Launcher', 'Ranged Weapons'),
      weapon('Scout Sniper Rifle', 'Ranged Weapons'),
    ]
    const press = (choices: readonly LoadoutChoice[], name: string, action: 'spend' | 'free') =>
      saved(choices, poolHandlers(model, choices, weapons)[action](model.rows.find((candidate) => candidate.name === name)!))
    const armedSquad = ['Combat Knife', 'Combat Knife', 'Scout Sniper Rifle', 'Missile Launcher'].reduce(
      (choices, name) => press(choices, name, 'spend'),
      [squad, heavyWeapon],
    )

    it('saves the carrier in place of a default scout', () => {
      expect(countsOf(armedSquad[0]!)).toEqual({ boltgun: 0, shotgun: 0, knife: 2, heavy: 1, sniper: 1 })
    })

    it('takes a later weapon from a squadmate the build still holds', () => {
      expect(countsOf(press(armedSquad, 'Astartes Shotgun', 'spend')[0]!)).toEqual({
        boltgun: 0,
        shotgun: 1,
        knife: 1,
        heavy: 1,
        sniper: 1,
      })
    })

    it('sends the carrier away with his weapon and returns a default scout', () => {
      const putDown = press(armedSquad, 'Missile Launcher', 'free')
      expect(putDown.map(countsOf)).toEqual([
        { boltgun: 1, shotgun: 0, knife: 2, heavy: 0, sniper: 1 },
        { bolter: 0, missile: 0 },
      ])
    })
  })

  describe('a plague marine squad adding specialists filed under its own group', () => {
    const size = 4
    const marines: LoadoutChoice = {
      ...choice(
        [armed('boltgun', size, size, ['Plague knives', 'Boltgun'], true), armed('spewer', 0, 1, ['Plague spewer', 'Plague knives'])],
        size,
      ),
      key: 'marines',
    }
    const special: LoadoutChoice = {
      ...choice([armed('melta', 0, 2, ['Plague knives', 'Meltagun']), armed('plasma', 0, 2, ['Plasma gun', 'Plague knives'])], 2, true),
      key: 'marines/special',
    }
    const model: LoadoutModel = {
      name: 'Plague Marine',
      fixed: [],
      members: [...marines.options, ...special.options].map((entry) => ({
        id: entry.id,
        choiceKey: marines.options.includes(entry) ? 'marines' : 'marines/special',
        baseCount: 0,
      })),
      rows: [
        { name: 'Boltgun', choiceKey: 'marines', optionId: 'boltgun' },
        { name: 'Plague spewer', choiceKey: 'marines', optionId: 'spewer' },
        { name: 'Meltagun', choiceKey: 'marines/special', optionId: 'melta' },
        { name: 'Plasma gun', choiceKey: 'marines/special', optionId: 'plasma' },
      ],
    }
    // The squad's group offers, and caps its default at, the room its nested specialists leave, as the build reports it.
    const press = (choices: readonly LoadoutChoice[], name: string, action: 'spend' | 'free') => {
      const [squad, specialists] = saved(choices, poolHandlers(model, choices, [])[action](model.rows.find((row) => row.name === name)!))
      const room = size - held(specialists!)
      return [{ ...squad!, room, options: squad!.options.map((entry) => (entry.default ? { ...entry, max: room } : entry)) }, specialists!]
    }
    const sequence = [
      ['Meltagun', 'spend'],
      ['Plasma gun', 'spend'],
      ['Plague spewer', 'spend'],
      ['Meltagun', 'free'],
      ['Plasma gun', 'free'],
    ] as const
    const steps: LoadoutChoice[][] = [[marines, special]]
    for (const [name, action] of sequence) steps.push(press(steps.at(-1)!, name, action))

    it.each(sequence.map(([name, action], at) => [`${action} ${name}`, at + 1] as const))('keeps the squad its size after %s', (_, at) => {
      expect(held(steps[at]![0]!) + held(steps[at]![1]!)).toBe(size)
    })

    it('takes a default marine for each specialist', () => {
      expect(countsOf(steps[2]![0]!)).toEqual({ boltgun: 2, spewer: 0 })
    })

    it('returns the body to the default loadout though its cap only grows once the specialist is gone', () => {
      const putDown = press(press([marines, special], 'Meltagun', 'spend'), 'Meltagun', 'free')
      expect(countsOf(putDown[0]!)).toEqual({ boltgun: size, spewer: 0 })
    })

    it('returns a default marine for each specialist put down', () => {
      expect(countsOf(steps[5]![0]!)).toEqual({ boltgun: 3, spewer: 1 })
    })
  })
})

it('lists ranged before melee wargear, defaults first within each, even after they are replaced', () => {
  const model: LoadoutModel = {
    name: 'Trooper',
    members: [],
    fixed: [{ name: 'Combat knife', count: 0 }],
    rows: [
      { name: 'Plasma pistol', choiceKey: 'group', optionId: 'pistol' },
      { name: 'Bolt carbine', choiceKey: 'group', optionId: 'carbine' },
    ],
  }
  const choices = [
    choice(
      [
        { ...option('pistol', 1, 1), name: 'Plasma pistol' },
        { ...option('carbine', 0, 1), name: 'Bolt carbine', default: true },
      ],
      1,
    ),
  ]
  const weapons = [
    weapon('Plasma pistol', 'Ranged Weapons'),
    weapon('Bolt carbine', 'Ranged Weapons'),
    weapon('Combat knife', 'Melee Weapons'),
  ]
  expect(orderedModelWargear(model, choices, weapons).map((entry) => entry.name)).toEqual(['Bolt carbine', 'Plasma pistol', 'Combat knife'])
})

it.each([
  ['spend', 0, 1],
  ['free', 1, 0],
] as const)('%s changes only an optional nested weapon, leaving its parent and other weapon slots intact', (action, count, expected) => {
  const gun = { name: 'Gun', choiceKey: 'loadout/pair/guns', optionId: 'gun' }
  const model: LoadoutModel = {
    name: 'Leader',
    fixed: [],
    members: [{ id: 'leader', choiceKey: null, baseCount: 1 }],
    rows: [
      { name: 'Blade and Gun', pieces: ['Blade', 'Gun'], choiceKey: 'loadout', optionId: 'pair' },
      { name: 'Blade', choiceKey: 'loadout/pair/blades', optionId: 'blade' },
      gun,
    ],
  }
  const choices = [
    { ...choice([{ ...option('pair', 1, 2), default: true }], 2), key: 'loadout' },
    { ...choice([{ ...option('blade', 0, 2), default: true }], 2), key: 'loadout/pair/blades' },
    { ...choice([{ ...option('gun', count, 2), default: true }], 2, true), key: gun.choiceKey },
  ]
  expect(poolHandlers(model, choices, [weapon('Gun', 'Ranged Weapons'), weapon('Blade', 'Melee Weapons')])[action](gun)).toEqual([
    [gun.choiceKey, { gun: expected }],
  ])
})

it.each([true, false])('cannot empty a required weapon slot with default=%s', (isDefault) => {
  const row = { name: 'Blade', choiceKey: 'weapons', optionId: 'blade' }
  const model: LoadoutModel = { name: 'Leader', fixed: [], members: [{ id: 'leader', choiceKey: null, baseCount: 1 }], rows: [row] }
  const group = { ...choice([{ ...option('blade', 1, 2), default: isDefault }], 2), key: row.choiceKey }
  expect(poolHandlers(model, [group], []).free(row)).toBeNull()
})

it('returns a required replacement to the default weapon without emptying the slot', () => {
  const rows = [
    { name: 'Blade', choiceKey: 'weapons', optionId: 'blade' },
    { name: 'Axe', choiceKey: 'weapons', optionId: 'axe' },
  ]
  const model: LoadoutModel = { name: 'Leader', fixed: [], members: [{ id: 'leader', choiceKey: null, baseCount: 1 }], rows }
  const group = { ...choice([{ ...option('blade', 0, 2), default: true }, option('axe', 1, 2)], 2), key: 'weapons' }
  expect(poolHandlers(model, [group], []).free(rows[1]!)).toEqual([['weapons', { axe: 0, blade: 1 }]])
})

describe('a suit with separate two-slot weapon and drone groups', () => {
  const keys = { guns: 'suit/weapons', drones: 'suit/drones' }
  const rows = [
    { name: 'Plasma rifle', choiceKey: keys.guns, optionId: 'plasma' },
    { name: 'Missile pod', choiceKey: keys.guns, optionId: 'missile' },
    { name: 'Gun Drone', choiceKey: keys.drones, optionId: 'gun' },
    { name: 'Marker Drone', choiceKey: keys.drones, optionId: 'marker' },
    { name: 'Shield Drone', choiceKey: keys.drones, optionId: 'shield' },
  ]
  const model: LoadoutModel = { name: 'Suit', fixed: [], members: [{ id: 'suit', choiceKey: null, baseCount: 1 }], rows }
  const weapons = rows.slice(0, 3).map(({ name }) => weapon(name, 'Ranged Weapons'))
  const handlers = (gun: number, shield: number) =>
    poolHandlers(
      model,
      [
        { ...choice([option('plasma', 2, 2), option('missile', 0, 2)], 2), key: keys.guns, least: 2, multiplePerModel: true },
        {
          ...choice([option('gun', gun, 1), option('marker', 0, 1), option('shield', shield, 1)], 2, true),
          key: keys.drones,
          multiplePerModel: true,
        },
      ],
      weapons,
    )

  it('adds a Gun Drone without replacing either plasma rifle', () => {
    expect(handlers(0, 0).spend(rows[2]!)).toEqual([[keys.drones, { gun: 1 }]])
  })

  it('adds a Marker Drone alongside a Shield Drone', () => {
    expect(handlers(0, 1).spend(rows[3]!)).toEqual([[keys.drones, { marker: 1 }]])
  })

  it('requires removing a drone before taking a third', () => {
    expect(handlers(1, 1).spend(rows[3]!)).toBeNull()
  })

  it('keeps both weapon slots filled when a rifle is removed', () => {
    expect(handlers(0, 0).free(rows[0]!)).toEqual([[keys.guns, { plasma: 1, missile: 1 }]])
  })
})

it.each([
  [1, 'free'],
  [2, 'free'],
  [1, 'spend'],
  [2, 'spend'],
  [0, 'restore'],
  [1, 'restore'],
] as const)('updating %s specialists through %s keeps sibling weapon allocations in step', (specialists, action) => {
  const rows = [
    { name: 'Rifle and Knife', pieces: ['Rifle', 'Knife'], choiceKey: 'models', optionId: 'regular' },
    { name: 'Cannon', choiceKey: 'models/specialist/ranged', optionId: 'cannon' },
    { name: 'Blade', choiceKey: 'models/specialist/melee', optionId: 'blade' },
  ]
  const model: LoadoutModel = {
    name: 'Trooper',
    fixed: [],
    rows,
    members: ['regular', 'specialist'].map((id) => ({ id, choiceKey: 'models', baseCount: 0 })),
  }
  const owner = { id: 'specialist', name: 'Specialist', profile: null }
  const choices = [
    { ...choice([{ ...option('regular', 4 - specialists, 4), default: true }, option('specialist', specialists, 2)], 4), key: 'models' },
    { ...choice([option('cannon', specialists, 2)], 2), key: rows[1]!.choiceKey, owner, carried: true },
    { ...choice([{ ...option('blade', specialists, 2), default: true }], 2), key: rows[2]!.choiceKey, owner, carried: true },
    { ...choice([option('scope', Math.max(0, specialists - 1), 2)], 2, true), key: 'models/specialist/extras', owner, carried: true },
  ]
  expect(
    poolHandlers(model, choices, [weapon('Rifle', 'Ranged Weapons'), weapon('Cannon', 'Ranged Weapons'), weapon('Blade', 'Melee Weapons')])[
      action === 'restore' ? 'spend' : action
    ](rows[action === 'spend' ? 0 : 1]!),
  ).toEqual(
    action === 'restore'
      ? [
          ['models', { regular: 3 - specialists, specialist: specialists + 1 }],
          ['models/specialist/ranged', { cannon: specialists + 1 }],
          ['models/specialist/melee', { blade: specialists + 1 }],
        ]
      : [
          ['models/specialist/ranged', { cannon: specialists - 1 }],
          ['models', { regular: 5 - specialists, specialist: specialists - 1 }],
          ['models/specialist/melee', { blade: specialists - 1 }],
        ],
  )
})

it('matches a weapon within a bundle by its existing profile name', () => {
  expect(
    weaponProfilesFor({ name: 'Kroot rifle', pieces: ['Kroot rifle'] }, [
      { ...weapon('Kroot rifle (Ranged)', 'Ranged Weapons'), equipmentName: 'Kroot bolt thrower and Kroot rifle' },
      { ...weapon('Kroot bolt thrower', 'Ranged Weapons'), equipmentName: 'Kroot bolt thrower and Kroot rifle' },
    ]).map((profile) => profile.name),
  ).toEqual(['Kroot rifle (Ranged)'])
})

describe('why one more of an option cannot be added', () => {
  it("names the option's own cap", () => {
    const group = choice([option('blaster', 8, 10), option('special', 2, 2)], 10)
    expect(increaseBlocked(group, group.options[1]!)).toBe('Max 2')
  })

  it('names a group with no room left', () => {
    const group = choice([option('heavy', 1, 1), option('special', 2, 2), option('plasma', 0, 1)], 3)
    expect(increaseBlocked(group, group.options[2]!)).toBe('Group full: 3/3')
  })

  it('names nothing while the option and its group both have room', () => {
    const group = choice([option('blaster', 1, 3), option('carbine', 0, 3)], 3)
    expect(increaseBlocked(group, group.options[1]!)).toBeNull()
  })
})

describe('a row carrying a piece a battle names', () => {
  it('is not a longer weapon that contains its name', () => {
    expect(rowCarries({ name: 'Heavy bolt pistol' }, 'Bolt pistol')).toBe(false)
  })

  it('is a pairing holding the piece', () => {
    expect(rowCarries({ name: 'Lasgun and Vox-caster', pieces: ['Lasgun', 'Vox-caster'] }, 'Vox-caster')).toBe(true)
  })
})
