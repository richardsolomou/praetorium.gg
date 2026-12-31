import { describe, expect, it } from 'vitest'
import { combatSurvivors, validCombatSurvivors } from './combatSurvivors'
import { vsAbilityId, vsBuiltUnit } from './vsDataBuild'
import { vsAbilityBearers } from './vsDataRoster'
import { vsDataDefinitions } from './vsDataConstruction'
import { record, releaseOf } from './vsRecord.fixtures'

const definitions = vsDataDefinitions(
  releaseOf({
    unit: {
      squad: record('Squad', { faction: 'f', keywords: ['INFANTRY'], sizes: [5, 10] }),
      walker: record('Walker', { faction: 'f', keywords: ['VEHICLE'], sizes: [1, 2, 3] }),
      pair: record('Pair', { faction: 'f', keywords: ['INFANTRY'], sizes: [2], wargear: { token: 1 } }),
      retinue: record('Retinue', { faction: 'f', keywords: ['INFANTRY'], sizes: [1, 2] }),
    },
    model: {
      'squad.sergeant': record('Sergeant', { unit: 'squad', min: 1, max: 1, wargear: { pistol: 1, sword: 1 } }),
      'squad.trooper': record('Trooper', { unit: 'squad', min: 4, max: 9, wargear: { pistol: 1, rifle: 1 } }),
      'walker.walker': record('Walker', { unit: 'walker', min: 1, max: 3, wargear: { 'fist-and-gun': 1 } }),
      'pair.leader': record('Leader', { unit: 'pair', min: 1, max: 1, wargear: { pistol: 1 } }),
      'pair.gunner': record('Gunner', { unit: 'pair', min: 1, max: 1, wargear: { rifle: 1 } }),
      'retinue.leader': record('Leader', { unit: 'retinue', min: 1, max: 1, wargear: { pistol: 1 } }),
      'retinue.aide': record('Aide', { unit: 'retinue', min: 0, max: 1, wargear: { sword: 1 } }),
    },
    'roster-option': {
      'squad.special': record('Special weapon', {
        unit: 'squad',
        carrier: 'squad.trooper',
        choose: { min: 0, max: 2 },
        replaces: { rifle: 1 },
        choices: ['plasma'],
      }),
      'squad.icon': record('Icon', { unit: 'squad', carrier: 'squad.trooper', choose: { min: 0, max: 1 }, choices: ['icon'] }),
      'pair.swap': record('Swap', { unit: 'pair', choose: { min: 0, max: 1 }, replaces: { rifle: 1 }, choices: ['plasma'] }),
      'pair.charm': record('Charm', { unit: 'pair', choose: { min: 0, max: 1 }, choices: ['charm'] }),
      'retinue.charm': record('Charm', { unit: 'retinue', choose: { min: 0, max: 1 }, choices: ['charm'] }),
      'walker.token': record('Token', { unit: 'walker', choose: { min: 0, max: 1 }, choices: ['token'] }),
      'walker.swap': record('Swap', { unit: 'walker', choose: { min: 0, max: 1 }, replaces: { 'fist-and-gun': 1 }, choices: ['plasma'] }),
    },
    wargear: {
      pistol: record('Pistol', {}),
      sword: record('Sword', {}),
      rifle: record('Rifle', {}),
      plasma: record('Plasma gun', {}),
      icon: record('Icon', { rules: ['squad.banner'] }),
      token: record('Token', {}),
      charm: record('Charm', {}),
      'fist-and-gun': record('Fist and gun', { includes: { fist: 1, gun: 1 } }),
      fist: record('Fist', {}),
      gun: record('Gun', {}),
    },
  }),
)

const squad = (options: Record<string, Record<string, number>> = {}) =>
  vsBuiltUnit(definitions, 'squad', { models: { 'squad.sergeant': 1, 'squad.trooper': 9 }, options })
const lines = (unit: ReturnType<typeof squad>) =>
  unit.carriers.map((carrier) => `${carrier.models} ${carrier.name}: ${carrier.weapons.map((w) => `${w.count} ${w.name}`).join(', ')}`)

describe('a VS pick built by VS Data', () => {
  it('splits the models taking a swap from those keeping what it replaces', () => {
    expect(lines(squad({ 'squad.special': { plasma: 2 } }))).toEqual([
      '1 Sergeant: 1 Pistol, 1 Sword',
      '7 Trooper: 7 Pistol, 7 Rifle',
      '2 Trooper: 2 Pistol, 2 Plasma gun',
    ])
  })

  it('gives an addition to one model of the largest group', () => {
    expect(lines(squad({ 'squad.special': { plasma: 2 }, 'squad.icon': { icon: 1 } }))[2]).toBe('1 Trooper: 1 Pistol, 1 Rifle, 1 Icon')
  })

  it('counts its wargear as VS Data carries it', () => {
    expect(squad({ 'squad.special': { plasma: 2 } }).wargear).toEqual([
      { name: 'Pistol', count: 10, records: [{ id: 'pistol', count: 10 }] },
      { name: 'Sword', count: 1, records: [{ id: 'sword', count: 1 }] },
      { name: 'Rifle', count: 7, records: [{ id: 'rifle', count: 7 }] },
      { name: 'Plasma gun', count: 2, records: [{ id: 'plasma', count: 2 }] },
    ])
  })

  it('names the contents of a bundle in its place', () => {
    expect(vsBuiltUnit(definitions, 'walker', { models: { 'walker.walker': 2 }, options: {} }).wargear).toEqual([
      { name: 'Fist', count: 2, records: [{ id: 'fist', count: 2 }] },
      { name: 'Gun', count: 2, records: [{ id: 'gun', count: 2 }] },
    ])
  })

  it('gives an option without a carrier to the model holding what it replaces', () => {
    const pair = vsBuiltUnit(definitions, 'pair', { models: {}, options: { 'pair.swap': { plasma: 1 } } })
    expect(pair.carriers.find((carrier) => carrier.name === 'Gunner')?.weapons).toEqual([
      { name: 'Plasma gun', count: 1, wargear: ['plasma'] },
    ])
  })

  it('keeps what the unit has rather than a model apart from its models', () => {
    const pair = vsBuiltUnit(definitions, 'pair', { models: {}, options: {} })
    expect(pair.carriers.at(-1)).toMatchObject({ unitWide: true, models: 0, weapons: [{ name: 'Token', count: 1 }] })
  })

  it('keeps an option without a carrier the unit’s where it fields one model of several kinds', () => {
    const retinue = vsBuiltUnit(definitions, 'retinue', {
      models: { 'retinue.leader': 1, 'retinue.aide': 0 },
      options: { 'retinue.charm': { charm: 1 } },
    })
    expect(lines(retinue)).toEqual(['1 Leader: 1 Pistol', '0 Retinue: 1 Charm'])
    expect(retinue.carriers.at(-1)).toMatchObject({ unitWide: true, models: 0 })
  })

  it('gives each kind of model a row for each choice its options offer', () => {
    expect(squad({ 'squad.special': { plasma: 2 } }).models[1]?.rows.map((row) => row.name)).toContain('Plasma gun')
  })

  it('steps between sizes it cannot field every one of', () => {
    expect(squad().size).toEqual({ min: 5, max: 10, models: 10, options: [5, 10] })
  })

  it('steps by one model where it fields every size between its smallest and largest', () => {
    expect(vsBuiltUnit(definitions, 'walker', { models: { 'walker.walker': 2 }, options: {} }).size.options).toBeUndefined()
  })
})

describe('wargear an option gives some of a unit’s models', () => {
  const iconned = squad({ 'squad.icon': { icon: 1 } })

  it('gives the ability it brings to the carrier bearing it', () =>
    expect(iconned.carriers.find((carrier) => carrier.weapons.some((weapon) => weapon.name === 'Icon'))?.abilities).toEqual({
      [vsAbilityId('squad.banner')]: 1,
    }))

  it('gives it to no other carrier', () =>
    expect(
      iconned.carriers.filter((carrier) => !carrier.weapons.some((weapon) => weapon.name === 'Icon')).map((carrier) => carrier.abilities),
    ).toEqual([undefined, undefined]))

  it('counts its bearers among the models of their kind', () =>
    expect(
      vsAbilityBearers(definitions, iconned.unit, 'squad.banner').map(({ model, bearers, models }) => [model.id, bearers, models]),
    ).toEqual([['squad.trooper', 1, 9]]))
})

describe('an option without a carrier on a unit of one kind of model', () => {
  const walkers = (models: number, options: Record<string, Record<string, number>>) =>
    vsBuiltUnit(definitions, 'walker', { models: { 'walker.walker': models }, options })

  it('keeps what no model replaces the unit’s where it fields several, as a Plasmacyte for three Destroyers', () => {
    const unit = walkers(2, { 'walker.token': { token: 1 } })
    expect(lines(unit)).toEqual(['2 Walker: 2 Fist, 2 Gun', '0 Walker: 1 Token'])
    expect(unit.carriers[1]).toMatchObject({ unitWide: true })
  })

  it('keeps what no model replaces the unit’s even where it fields just one', () =>
    expect(lines(walkers(1, { 'walker.token': { token: 1 } }))).toEqual(['1 Walker: 1 Fist, 1 Gun', '0 Walker: 1 Token']))

  it('splits the models taking a swap from those keeping what it replaces', () =>
    expect(lines(walkers(3, { 'walker.swap': { plasma: 1 } }))).toEqual(['2 Walker: 2 Fist, 2 Gun', '1 Walker: 1 Plasma gun']))

  it('fields the unit at full strength without counting what it holds as a model', () => {
    const { carriers } = walkers(2, { 'walker.token': { token: 1 } })
    expect(combatSurvivors(carriers, 2)).toEqual(carriers)
    expect(validCombatSurvivors(carriers, carriers, 2)).toBe(true)
  })
})
