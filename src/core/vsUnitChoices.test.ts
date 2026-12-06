import { describe, expect, it } from 'vitest'
import {
  VS_ALLEGIANCE,
  VS_ENHANCEMENT,
  VS_MODELS,
  vsFirstPick,
  vsModelKinds,
  vsUnitChoices,
  vsUnitToggles,
  vsWithSpread,
} from './unitChoices'
import { definitions } from './vsUnit.fixtures'
import { vsFirstFielding, vsUnitDefinitions, vsUnitOptions, vsUnitRecords, vsWithChoice } from './vsDataUnit'

const squad = vsFirstFielding(definitions, 'host.squad')
const choiceOf = (unit: typeof squad, key: string, roster?: { faction: string; detachments: string[] }, book = definitions) =>
  vsUnitChoices(book, unit, roster ? { roster } : {}).find((choice) => choice.key === key)
const vanguard = { faction: 'host', detachments: ['host.vanguard'] }
// The same book with VS Data's prices for the squad's wargear and the Vanguard's Banner.
const priced: typeof definitions = {
  ...definitions,
  points: [
    {
      id: 'test',
      factions: [
        {
          id: 'host',
          detachments: [{ id: 'host.vanguard', dp: 0, enhancements: [{ id: 'host.vanguard.banner', points: 15 }] }],
          units: [
            {
              id: 'host.squad',
              name: 'Squad',
              tiers: [],
              wargear: [
                { item: 'host.sword', points: 5 },
                { item: 'host.rifle', points: 2 },
              ],
            },
          ],
        },
      ],
    },
  ],
}
const offered = (id: string, name: string, count: number, points = 0) => ({ id, name, points, count, min: 0, max: 1 })

describe('vsUnitChoices', () => {
  it('lets a full option swap to its other choice', () => {
    const armed = vsWithChoice(definitions, squad, 'host.squad.sergeant-rifle', { 'host.sword': 1 })
    expect(choiceOf(armed, 'host.squad.sergeant-rifle')?.options.find((option) => option.id === 'host.pistol')?.max).toBe(1)
  })

  it('holds a choice to its cap while the option has room', () => {
    expect(choiceOf(squad, 'host.squad.trooper-rifle')?.options[0]?.max).toBe(1)
  })

  it('divides a unit between models it counts freely', () => {
    expect(choiceOf(vsFirstFielding(definitions, 'host.band'), VS_MODELS)).toEqual({
      key: VS_MODELS,
      name: 'Models',
      chosen: '',
      optional: false,
      carried: false,
      room: 4,
      uniform: false,
      owner: null,
      options: [
        { id: 'host.band.archer', name: 'Archer', points: 0, count: 4, min: 0, max: 4, profile: 'host.band.archer' },
        { id: 'host.band.spear', name: 'Spear', points: 0, count: 0, min: 0, max: 4, profile: 'host.band.spear' },
      ],
    })
  })

  it('draws an option with what it takes, what it replaces, and their prices', () => {
    const armed = vsWithChoice(definitions, squad, 'host.squad.sergeant-rifle', { 'host.sword': 1 })
    expect(choiceOf(armed, 'host.squad.sergeant-rifle', undefined, priced)).toEqual({
      key: 'host.squad.sergeant-rifle',
      name: 'Sergeant rifle',
      chosen: 'host.sword',
      optional: true,
      carried: false,
      room: 1,
      ownSlot: true,
      replaces: [{ name: 'Rifle', count: 1, points: 2 }],
      caps: [],
      uniform: false,
      owner: null,
      options: [offered('host.sword', 'Sword', 1, 5), offered('host.pistol', 'Pistol', 0)],
    })
  })

  it('asks for an option every model must take, a few per model', () => {
    expect(choiceOf(vsFirstFielding(definitions, 'host.oathsworn'), 'host.oathsworn.tokens')).toMatchObject({
      optional: false,
      least: 2,
      multiplePerModel: true,
    })
  })

  it('names the options each model takes only one of together', () => {
    const oathsworn = vsFirstFielding(definitions, 'host.oathsworn')
    expect(choiceOf(oathsworn, 'host.oathsworn.blade')?.oneWith).toEqual(['host.oathsworn.charm'])
    expect(choiceOf(oathsworn, 'host.oathsworn.charm')?.oneWith).toEqual(['host.oathsworn.blade'])
    expect(choiceOf(oathsworn, 'host.oathsworn.tokens')?.oneWith).toBeUndefined()
  })

  it('counts no models where only one kind is free', () => {
    expect(choiceOf(squad, VS_MODELS)).toBeUndefined()
  })

  it('offers an Enhancement only from the roster’s Detachments', () => {
    const captain = vsFirstFielding(definitions, 'host.captain')
    expect(choiceOf(captain, VS_ENHANCEMENT, { faction: 'host', detachments: ['host.rearguard'] })).toBeUndefined()
  })

  it('draws the Enhancement a unit holds, priced by its Detachment', () => {
    const captain = { ...vsFirstFielding(definitions, 'host.captain'), enhancement: 'host.vanguard.banner' }
    expect(choiceOf(captain, VS_ENHANCEMENT, vanguard, priced)).toEqual({
      key: VS_ENHANCEMENT,
      name: 'Enhancements',
      chosen: 'host.vanguard.banner',
      optional: true,
      carried: false,
      room: 1,
      uniform: false,
      owner: null,
      options: [offered('host.vanguard.banner', 'Banner', 1, 15)],
    })
  })

  it('offers an Enhancement to a unit it admits', () => {
    const captain = vsFirstFielding(definitions, 'host.captain')
    expect(choiceOf(captain, VS_ENHANCEMENT, { faction: 'host', detachments: ['host.vanguard'] })?.options[0]?.id).toBe(
      'host.vanguard.banner',
    )
  })

  it('marks an option that replaces nothing as one that only adds', () => {
    expect(choiceOf(vsFirstFielding(definitions, 'host.captain'), 'host.captain.captain-wargear')?.addsOnly).toBe(true)
  })

  it('leaves an option that replaces wargear unmarked', () => {
    expect(choiceOf(squad, 'host.squad.sergeant-rifle')?.addsOnly).toBeUndefined()
  })

  it('requires an allegiance its Detachment requires', () => {
    expect(choiceOf(squad, VS_ALLEGIANCE, { faction: 'host', detachments: ['host.vanguard'] })?.optional).toBe(false)
  })

  it('draws the allegiance a unit holds among those its Detachment offers', () => {
    expect(choiceOf({ ...squad, allegiance: 'host.vanguard.red' }, VS_ALLEGIANCE, vanguard)).toEqual({
      key: VS_ALLEGIANCE,
      name: 'Allegiance',
      chosen: 'host.vanguard.red',
      optional: false,
      carried: false,
      room: 1,
      uniform: false,
      owner: null,
      options: [offered('host.vanguard.red', 'Red', 1), offered('host.vanguard.blue', 'Blue', 0)],
    })
  })

  it('keeps the allegiance a unit holds once its Detachment is gone, and lets it be put down', () => {
    const sworn = { ...squad, allegiance: 'host.vanguard.red' }
    expect(choiceOf(sworn, VS_ALLEGIANCE, { faction: 'host', detachments: ['host.rearguard'] })).toMatchObject({
      optional: true,
      options: [offered('host.vanguard.red', 'Red', 1)],
    })
  })
})

describe('vsUnitToggles', () => {
  it('offers the Warlord to a CHARACTER of the roster’s book', () => {
    const captain = vsFirstFielding(definitions, 'host.captain')
    expect(vsUnitToggles(definitions, captain, { roster: { faction: 'host', detachments: [] } })).toHaveLength(1)
  })

  it('offers the Warlord to the CHARACTER model of a unit that is not one', () => {
    const command = vsFirstFielding(definitions, 'host.command')
    expect(vsUnitToggles(definitions, command, { roster: { faction: 'host', detachments: [] } })[0]?.key).toBe('host.command.commander')
  })

  it('requires the Warlord a faction without Detachments names', () => {
    const walker = vsFirstFielding(definitions, 'titans.walker')
    expect(vsUnitToggles(definitions, walker, { roster: { faction: 'titans', detachments: [] } })[0]?.required).toBe(true)
  })

  it('requires the Warlord of a model VS Data says must hold it', () => {
    const primarch = vsFirstFielding(definitions, 'host.primarch')
    expect(vsUnitToggles(definitions, primarch, { roster: { faction: 'host', detachments: [] } })[0]?.required).toBe(true)
  })

  it('requires no Warlord of such a model beside another unit holding it', () => {
    const primarch = vsFirstFielding(definitions, 'host.primarch')
    const roster = { faction: 'host', detachments: [] }
    expect(vsUnitToggles(definitions, primarch, { roster, warlordElsewhere: true })[0]?.required).toBeUndefined()
  })

  it('offers no Warlord to a CHARACTER whose models VS Data keeps from the role', () => {
    const veterans = vsFirstFielding(definitions, 'host.veterans')
    expect(vsUnitToggles(definitions, veterans, { roster: { faction: 'host', detachments: [] } })).toEqual([])
  })

  it('keys the Warlord by the unit’s CHARACTER model', () => {
    const retinue = vsFirstFielding(definitions, 'host.retinue')
    expect(vsUnitToggles(definitions, retinue, { roster: { faction: 'host', detachments: [] } })).toEqual([
      { key: 'host.retinue.lord', name: 'Warlord', selected: false },
    ])
  })

  it('keys the Warlord by the model a Detachment grants it', () => {
    const retinue = vsFirstFielding(definitions, 'host.retinue')
    expect(vsUnitToggles(definitions, retinue, { roster: { faction: 'host', detachments: ['host.court'] } })).toEqual([
      { key: 'host.retinue.herald', name: 'Warlord', selected: false },
    ])
  })

  it('keys and requires the Warlord by the model a Detachment requires', () => {
    const retinue = vsFirstFielding(definitions, 'host.retinue')
    expect(vsUnitToggles(definitions, retinue, { roster: { faction: 'host', detachments: ['host.conclave'] } })).toEqual([
      { key: 'host.retinue.herald', name: 'Warlord', selected: false, required: true },
    ])
  })

  it('keys the Warlord by the unit’s one leader when no model is a CHARACTER', () => {
    const pack = vsFirstFielding(definitions, 'host.pack')
    expect(vsUnitToggles(definitions, pack, { roster: { faction: 'host', detachments: [] } })[0]?.key).toBe('host.pack.leader')
  })

  it('offers no Warlord to a unit without CHARACTER', () => {
    expect(vsUnitToggles(definitions, squad, { roster: { faction: 'host', detachments: [] } })).toEqual([])
  })
})

describe('vsModelKinds', () => {
  it('draws no card for a unit with nothing to choose', () => {
    expect(vsModelKinds(definitions, vsFirstFielding(definitions, 'titans.walker'))).toEqual([])
  })

  it('takes what an option replaces off the model’s own wargear', () => {
    const armed = vsWithChoice(definitions, squad, 'host.squad.trooper-rifle', { 'host.cannon': 1 })
    const trooper = vsModelKinds(definitions, armed).find((kind) => kind.name === 'Trooper')
    expect(trooper?.fixed).toEqual([{ name: 'Rifle', count: 3 }])
  })
})

describe('vsUnitRecords', () => {
  it('reads a unit’s options alone as the whole release does', () => {
    const alone = vsUnitDefinitions(vsUnitRecords(definitions, 'host.squad')!)
    expect(vsUnitOptions(alone, squad)).toEqual(vsUnitOptions(definitions, squad))
  })
})

describe('vsWithSpread', () => {
  const brood = vsFirstFielding(definitions, 'host.brood')
  const option = 'host.brood.fleshborer'

  it('takes a uniform option’s main choice on every carrier', () => {
    expect(vsWithSpread(definitions, brood, option, {}, { 'host.devourer': 10, 'host.spike': 0 }).options).toEqual({
      [option]: { 'host.devourer': 10 },
    })
  })

  it('hands a substitute put down back to the main choice', () => {
    const current = { 'host.devourer': 9, 'host.spike': 1 }
    const held = vsWithSpread(definitions, brood, option, {}, current)
    expect(vsWithSpread(definitions, held, option, current, { 'host.spike': 0 }).options).toEqual({ [option]: { 'host.devourer': 10 } })
  })

  it('keeps the substitutes when the main choice is taken whole', () => {
    const spiked = vsWithSpread(definitions, brood, option, {}, { 'host.spike': 1 })
    const current = { 'host.devourer': 0, 'host.spike': 1 }
    expect(vsWithSpread(definitions, spiked, option, current, { 'host.devourer': 10, 'host.spike': 0 }).options).toEqual({
      [option]: { 'host.devourer': 9, 'host.spike': 1 },
    })
  })
})

describe('uniform options tied together', () => {
  it('take the same choice on every carrier', () => {
    const veterans = vsFirstFielding(definitions, 'host.veterans')
    expect(vsWithSpread(definitions, veterans, 'host.veterans.veteran-pistol', {}, { 'host.sword': 2 }).options).toEqual({
      'host.veterans.veteran-pistol': { 'host.sword': 2 },
      'host.veterans.sergeant-pistol': { 'host.sword': 1 },
    })
  })
})

describe('vsFirstPick', () => {
  it('leaves a required allegiance of several for the player to choose', () => {
    expect(
      vsFirstPick(definitions, 'host.squad', { roster: { faction: 'host', detachments: ['host.vanguard'] } }).allegiance,
    ).toBeUndefined()
  })

  it('takes the one allegiance it must, outside the Detachment that asks another, with the wargear it requires', () => {
    const sworn = vsFirstPick(definitions, 'host.oathsworn')
    expect(sworn.allegiance).toBe('host.vanguard.red')
    expect(sworn.options?.['host.oathsworn.blade']).toEqual({ 'host.pistol': 2 })
    const rearguard = vsFirstPick(definitions, 'host.oathsworn', { roster: { faction: 'host', detachments: ['host.rearguard'] } })
    expect(rearguard.allegiance).toBe('host.vanguard.blue')
    expect(rearguard.options?.['host.oathsworn.blade']).toEqual({ 'host.sword': 2 })
  })

  it('takes no allegiance its datasheet does not offer', () => {
    expect(vsFirstPick(definitions, 'host.squad', {}, 'host.vanguard.green').allegiance).toBeUndefined()
  })

  it('takes the wargear the allegiance a datasheet stands for requires', () => {
    expect(vsFirstPick(definitions, 'host.squad', {}, 'host.vanguard.red').options?.['host.squad.trooper-rifle']).toEqual({
      'host.cannon': 1,
    })
  })
})
