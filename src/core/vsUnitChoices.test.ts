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
const rearguard = { faction: 'host', detachments: ['host.rearguard'] }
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
    expect(choiceOf(captain, VS_ENHANCEMENT, rearguard)).toBeUndefined()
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
    expect(choiceOf(captain, VS_ENHANCEMENT, vanguard)?.options[0]?.id).toBe('host.vanguard.banner')
  })

  it('marks an option that replaces nothing as one that only adds', () => {
    expect(choiceOf(vsFirstFielding(definitions, 'host.captain'), 'host.captain.captain-wargear')?.addsOnly).toBe(true)
  })

  it('leaves an option that replaces wargear unmarked', () => {
    expect(choiceOf(squad, 'host.squad.sergeant-rifle')?.addsOnly).toBeUndefined()
  })

  it('requires an allegiance its Detachment requires', () => {
    expect(choiceOf(squad, VS_ALLEGIANCE, vanguard)?.optional).toBe(false)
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
    expect(choiceOf(sworn, VS_ALLEGIANCE, rearguard)).toMatchObject({
      optional: true,
      options: [offered('host.vanguard.red', 'Red', 1)],
    })
  })
})

describe('vsUnitToggles', () => {
  const toggles = (unit: string, detachments: string[] = [], warlordElsewhere?: boolean) =>
    vsUnitToggles(definitions, vsFirstFielding(definitions, unit), {
      roster: { faction: unit.split('.')[0]!, detachments },
      ...(warlordElsewhere ? { warlordElsewhere } : {}),
    })

  it.each([
    ['a CHARACTER of the roster’s book', 'host.captain', 'host.captain.captain'],
    ['the CHARACTER model of a unit that is not one', 'host.command', 'host.command.commander'],
    ['the CHARACTER model among a unit’s models', 'host.retinue', 'host.retinue.lord'],
    ['the unit’s one leader when no model is a CHARACTER', 'host.pack', 'host.pack.leader'],
  ])('offers the Warlord to %s', (_title, unit, model) => {
    expect(toggles(unit)).toEqual([{ key: model, kind: 'warlord', name: 'Warlord', selected: false }])
  })

  it('keys the Warlord by the model a Detachment grants it', () => {
    expect(toggles('host.retinue', ['host.court'])).toEqual([
      { key: 'host.retinue.herald', kind: 'warlord', name: 'Warlord', selected: false },
    ])
  })

  it('keys and requires the Warlord by the model a Detachment requires', () => {
    expect(toggles('host.retinue', ['host.conclave'])).toEqual([
      { key: 'host.retinue.herald', kind: 'warlord', name: 'Warlord', selected: false, required: true },
    ])
  })

  it('requires the Warlord a faction without Detachments names', () => {
    expect(toggles('titans.walker')[0]?.required).toBe(true)
  })

  it('requires the Warlord of a model VS Data says must hold it, unless another unit holds it', () => {
    expect(toggles('host.primarch')[0]?.required).toBe(true)
    expect(toggles('host.primarch', [], true)[0]?.required).toBeUndefined()
  })

  it.each([
    ['a CHARACTER whose models VS Data keeps from the role', 'host.veterans'],
    ['a unit without CHARACTER', 'host.squad'],
  ])('offers no Warlord to %s', (_title, unit) => {
    expect(toggles(unit)).toEqual([])
  })
})

describe('vsModelKinds', () => {
  it('draws no card for a unit with nothing to choose', () => {
    expect(vsModelKinds(definitions, vsFirstFielding(definitions, 'titans.walker'))).toEqual([])
  })

  it('takes what an option replaces off the model’s own wargear', () => {
    const armed = vsWithChoice(definitions, squad, 'host.squad.trooper-rifle', { 'host.cannon': 1 })
    const trooper = vsModelKinds(definitions, armed).find((kind) => kind.name === 'Trooper')
    expect(trooper?.fixed).toEqual([{ name: 'Rifle', wargearIds: ['host.rifle'], count: 3 }])
  })

  // A Strike Team's support turret, and the Grenadier Squad's lasgun option at no Grenadiers.
  it('draws every freely counted kind, the unit’s own wargear on the first, and no option a kind at zero carries', () => {
    expect(vsModelKinds(definitions, vsFirstFielding(definitions, 'host.band'))).toEqual([
      {
        name: 'Archer',
        fixed: [{ name: 'Amulet', wargearIds: ['host.amulet'], count: 1 }],
        members: [{ id: 'host.band.archer', choiceKey: VS_MODELS, baseCount: 4 }],
        rows: [],
      },
      { name: 'Spear', fixed: [], members: [{ id: 'host.band.spear', choiceKey: VS_MODELS, baseCount: 0 }], rows: [] },
    ])
  })

  // A Tesseract Vault's four tesla spheres, a Termite's pair of combi-bolters, and Skorpekh Destroyers' Plasmacyte.
  it('counts each piece a model or a choice holds, and gives the one kind of model an option no model carries', () => {
    const relic = { choiceKey: 'host.primarch.relic' }
    expect(vsModelKinds(definitions, vsFirstFielding(definitions, 'host.primarch'))).toEqual([
      {
        name: 'Primarch',
        fixed: [
          { name: 'Pistol', wargearIds: ['host.pistol'] },
          { name: 'Sword', wargearIds: ['host.sword'], each: { 'host.primarch.primarch': 2 } },
          { name: 'Flamer', wargearIds: ['host.flamer'], each: { 'host.primarch.primarch': 2 } },
        ],
        members: [{ id: 'host.primarch.primarch', choiceKey: null, baseCount: 1 }],
        rows: [
          { ...relic, optionId: 'host.orb', name: 'Orb', wargearIds: ['host.orb'] },
          { ...relic, optionId: 'host.flamers', name: '2× Flamer', wargearIds: ['host.flamer'], pieces: ['Flamer'], each: { Flamer: 2 } },
        ],
      },
    ])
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

  // Termagants holding a spike rifle switch from devourers to spinefists.
  it('moves every carrier but the substitute’s to the main choice pressed', () => {
    const current = { 'host.devourer': 9, 'host.spike': 1 }
    const held = vsWithChoice(definitions, brood, option, current)
    expect(vsWithSpread(definitions, held, option, current, { 'host.spinefist': 1 }).options).toEqual({
      [option]: { 'host.spinefist': 9, 'host.spike': 1 },
    })
  })

  it('keeps the substitute when the main choice is put down', () => {
    const current = { 'host.devourer': 9, 'host.spike': 1 }
    const held = vsWithChoice(definitions, brood, option, current)
    expect(vsWithSpread(definitions, held, option, current, { 'host.devourer': 0 }).options).toEqual({ [option]: { 'host.spike': 1 } })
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

  // A Yaegir Theyn's bolt revolver arms every Yaegir without a magna-coil rifle or an APM launcher.
  it('arm the rest of a tied option’s carriers beside the substitutes it holds', () => {
    const veterans = vsWithChoice(definitions, vsFirstFielding(definitions, 'host.veterans'), 'host.veterans.veteran-pistol', {
      'host.spike': 1,
    })
    expect(vsWithSpread(definitions, veterans, 'host.veterans.sergeant-pistol', {}, { 'host.sword': 1 }).options).toEqual({
      'host.veterans.veteran-pistol': { 'host.spike': 1, 'host.sword': 1 },
      'host.veterans.sergeant-pistol': { 'host.sword': 1 },
    })
  })

  // A Vanguard Veteran's plasma pistol is not its Sergeant's.
  it('leave each other alone when only a substitute is taken', () => {
    const veterans = vsFirstFielding(definitions, 'host.veterans')
    expect(vsWithSpread(definitions, veterans, 'host.veterans.veteran-pistol', {}, { 'host.spike': 1 }).options).toEqual({
      'host.veterans.veteran-pistol': { 'host.spike': 1 },
    })
  })
})

describe('vsFirstPick', () => {
  it('leaves a required allegiance of several for the player to choose', () => {
    expect(vsFirstPick(definitions, 'host.squad', { roster: vanguard }).allegiance).toBeUndefined()
  })

  it('takes the one allegiance it must, outside the Detachment that asks another, with the wargear it requires', () => {
    const sworn = vsFirstPick(definitions, 'host.oathsworn')
    expect(sworn.allegiance).toBe('host.vanguard.red')
    expect(sworn.options?.['host.oathsworn.blade']).toEqual({ 'host.pistol': 2 })
    const swornInRearguard = vsFirstPick(definitions, 'host.oathsworn', { roster: rearguard })
    expect(swornInRearguard.allegiance).toBe('host.vanguard.blue')
    expect(swornInRearguard.options?.['host.oathsworn.blade']).toEqual({ 'host.sword': 2 })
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
