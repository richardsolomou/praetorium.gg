import { describe, expect, it } from 'vitest'
import { attachedUnitCount, attachedUnitList, attachedUnits, battleUnitCounts } from './attachedUnits'

const MARINES = { key: 'marines', formationOptions: ['deep-strike'], prebattleRules: ['infiltrators'] }
const LORD = { key: 'lord', attachedTo: 'marines', formationOptions: ['deep-strike'], prebattleRules: [] }
const SUPPORT = { key: 'support', attachedTo: 'marines', formationOptions: [], prebattleRules: [] }
const RHINO = { key: 'rhino', formationOptions: [], prebattleRules: [] }

describe('attachedUnits', () => {
  it('answers a character with the unit it joined', () => {
    expect(attachedUnits([MARINES, LORD], 'lord').map((unit) => unit.key)).toEqual(['marines', 'lord'])
  })

  it('answers a joined unit with the characters attached to it', () => {
    expect(attachedUnits([MARINES, LORD], 'marines').map((unit) => unit.key)).toEqual(['marines', 'lord'])
  })

  it('leaves a character naming a unit the log does not hold standing alone', () => {
    expect(attachedUnits([LORD], 'lord').map((unit) => unit.key)).toEqual(['lord'])
  })

  it('knows nothing about a unit that is not there', () => {
    expect(attachedUnits([MARINES], 'lord')).toEqual([])
  })

  it('answers a character joined to an attached character with the whole unit', () => {
    const guard = { key: 'guard', attachedTo: 'lord', formationOptions: [], prebattleRules: [] }
    expect(attachedUnits([MARINES, LORD, guard], 'guard').map((unit) => unit.key)).toEqual(['marines', 'lord', 'guard'])
  })

  it('leaves units attached in a loop standing alone', () => {
    const units = [
      { key: 'a', attachedTo: 'b' },
      { key: 'b', attachedTo: 'a' },
    ]
    expect(attachedUnits(units, 'a').map((unit) => unit.key)).toEqual(['a'])
  })
})

describe('attachedUnitList', () => {
  it('lists an attached unit once, under the unit that was joined', () => {
    expect(attachedUnitList([MARINES, LORD, RHINO]).map((unit) => unit.host.key)).toEqual(['marines', 'rhino'])
  })

  it('names the characters standing with the unit they joined', () => {
    expect(attachedUnitList([MARINES, LORD])[0]?.joined.map((unit) => unit.key)).toEqual(['lord'])
  })

  it('keeps a deployment ability every part of the unit has', () => {
    expect(attachedUnitList([MARINES, LORD])[0]?.formationOptions).toEqual(['deep-strike'])
  })

  it('drops a deployment ability the character it joined does not have', () => {
    expect(attachedUnitList([MARINES, { ...LORD, formationOptions: [] }])[0]?.formationOptions).toEqual([])
  })

  it('drops a pre-battle rule the character it joined does not have', () => {
    expect(attachedUnitList([MARINES, LORD])[0]?.prebattleRules).toEqual([])
  })

  it('leaves a unit standing alone with the abilities of its own datasheet', () => {
    expect(attachedUnitList([MARINES])[0]?.prebattleRules).toEqual(['infiltrators'])
  })
})

describe('a Dedicated Transport carrying Scouts', () => {
  const ride = { key: 'ride', keywords: ['Vehicle', 'Transport', 'Dedicated Transport'], formationOptions: [], prebattleRules: [] }
  const scouts = (key: string, more: { embarkedIn?: string; attachedTo?: string; prebattleRules?: string[] } = {}) => ({
    key,
    embarkedIn: 'ride',
    formationOptions: [],
    prebattleRules: ['scouts'],
    ...more,
  })
  const rideRules = (units: readonly (typeof ride | ReturnType<typeof scouts>)[]) =>
    attachedUnitList(units).find((unit) => unit.host.key === 'ride')?.prebattleRules

  it('makes the Scouts move where every unit embarked within it has Scouts', () => {
    expect(rideRules([ride, scouts('dominion'), scouts('celestians')])).toEqual(['scouts'])
  })

  it('makes none once a unit without Scouts embarks, or a Leader without it leads one', () => {
    expect(rideRules([ride, scouts('dominion'), scouts('sisters', { prebattleRules: [] })])).toEqual([])
    expect(
      rideRules([ride, scouts('dominion'), scouts('canoness', { embarkedIn: undefined, attachedTo: 'dominion', prebattleRules: [] })]),
    ).toEqual([])
  })

  it('makes none empty, or as a transport that is no Dedicated Transport', () => {
    expect(rideRules([ride])).toEqual([])
    expect(rideRules([{ ...ride, keywords: ['Vehicle', 'Transport'] }, scouts('dominion')])).toEqual([])
  })
})

describe('attachedUnitCount', () => {
  it('counts saved roster positions by the units they form', () => {
    expect(attachedUnitCount([{ key: 0 }, { key: 1, attachedTo: 0 }, { key: 2, attachedTo: 0 }, { key: 3 }])).toBe(2)
  })

  it('keeps an attachment whose target is missing as its own unit', () => {
    expect(attachedUnitCount([{ key: 0, attachedTo: 1 }])).toBe(1)
  })
})

describe('battleUnitCounts', () => {
  const onTable = { destroyed: false, deployed: true }

  it('counts leaders and supports with their bodyguard as one unit', () => {
    expect(
      battleUnitCounts([
        { ...MARINES, ...onTable },
        { ...LORD, ...onTable },
        { ...SUPPORT, ...onTable },
        { ...RHINO, ...onTable },
      ]),
    ).toEqual({
      total: 2,
      standing: 2,
      deployed: 2,
    })
  })

  it('counts surviving characters as the one unit they joined after their bodyguard is lost', () => {
    expect(
      battleUnitCounts([
        { ...MARINES, destroyed: true, deployed: true },
        { ...LORD, destroyed: false, deployed: true },
        { ...LORD, key: 'lord-two', destroyed: false, deployed: true },
      ]),
    ).toEqual({ total: 1, standing: 1, deployed: 1 })
  })

  it('counts what is left of an attachment loop as the Units list groups it', () => {
    // A loop stands each unit alone, so the destroyed one is not held and the two left form one unit, as on the shelf.
    expect(
      battleUnitCounts([
        { key: 'a', attachedTo: 'b', destroyed: false, deployed: true },
        { key: 'b', attachedTo: 'c', destroyed: false, deployed: true },
        { key: 'c', attachedTo: 'a', destroyed: true, deployed: true },
      ]),
    ).toEqual({ total: 3, standing: 1, deployed: 1 })
  })

  it('counts deployed units without grouping them through a unit still in reserves', () => {
    expect(
      battleUnitCounts([
        { key: 'a', attachedTo: 'b', destroyed: false, deployed: true },
        { key: 'b', attachedTo: 'c', destroyed: false, deployed: false },
        { key: 'c', attachedTo: 'd', destroyed: false, deployed: true },
        { key: 'd', attachedTo: 'a', destroyed: true, deployed: false },
      ]).deployed,
    ).toBe(2)
  })
})
