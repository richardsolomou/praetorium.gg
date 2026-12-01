import { describe, expect, it } from 'vitest'
import type { LoadoutChoice, LoadoutModel, WeaponProfileData } from './loadoutModel'
import { drawsAsSwaps, stepsFor, type SwapRow, undoSteps, weaponSwaps } from './weaponSwaps'

/** A group as VS Data names it: the model, then the weapons it replaces. */
const group = (key: string, gone: string, options: string[], chosen = '', model = 'Lieutenant'): LoadoutChoice => ({
  key,
  name: `${model} ${gone}`,
  chosen,
  optional: true,
  carried: false,
  room: 1,
  ownSlot: true,
  uniform: false,
  owner: null,
  options: options.map((name) => ({ id: name, name, points: 0, count: chosen === name ? 1 : 0, min: 0, max: 1 })),
})

const lieutenant = (answers: Record<string, string> = {}) => {
  const choices = [
    group('pistol', 'Bolt Pistol', ['Heavy Bolt Pistol'], answers.pistol),
    group(
      'all',
      'Bolt Pistol and Ceramite Fists and Master-crafted Bolter',
      ['Master-crafted Power Weapon and Neo-volkite Pistol and Power Fist', '2× Master-crafted Power Weapon and Neo-volkite Pistol'],
      answers.all,
    ),
    group(
      'pair',
      'Bolt Pistol and Master-crafted Bolter',
      ['Master-crafted Power Weapon and Neo-volkite Pistol', 'Master-crafted Power Weapon and Neo-volkite Pistol and Storm Shield'],
      answers.pair,
    ),
    group('fists', 'Ceramite Fists', ['Power Fist', 'Master-crafted Power Weapon'], answers.fists),
    group('bolter', 'Master-crafted Bolter', ['Master-crafted Power Weapon', 'Plasma Pistol', 'Power Fist'], answers.bolter),
  ]
  const model: LoadoutModel = {
    name: 'Lieutenant',
    // As VS Data counts them: what a swap answered now took away is no longer held.
    fixed: ['Bolt Pistol', 'Ceramite Fists', 'Master-crafted Bolter'].map((name) => ({
      name,
      count: choices.some((choice) => choice.chosen && choice.name.slice('Lieutenant '.length).split(' and ').includes(name)) ? 0 : 1,
    })),
    members: [{ id: 'lieutenant', choiceKey: null, baseCount: 1 }],
    rows: choices.flatMap((choice) => choice.options.map((option) => ({ choiceKey: choice.key, optionId: option.id, name: option.name }))),
  }
  return { model, choices }
}

const profile = (name: string, type: 'Ranged Weapons' | 'Melee Weapons') =>
  ({ id: name, name, type, values: [] }) as unknown as WeaponProfileData
const weapons = [
  profile('Bolt Pistol', 'Ranged Weapons'),
  profile('Heavy Bolt Pistol', 'Ranged Weapons'),
  profile('Master-crafted Bolter', 'Ranged Weapons'),
  profile('Plasma Pistol', 'Ranged Weapons'),
  profile('Neo-volkite Pistol', 'Ranged Weapons'),
  profile('Ceramite Fists', 'Melee Weapons'),
  profile('Power Fist', 'Melee Weapons'),
  profile('Master-crafted Power Weapon', 'Melee Weapons'),
]

const rowsOf = (answers: Record<string, string> = {}) => {
  const { model, choices } = lieutenant(answers)
  const rows = weaponSwaps(model, choices, weapons)
  return { model, choices, row: (name: string) => rows.find((row) => row.name === name)! }
}
const said = (move: SwapRow['tap']) => move && { gains: move.gains.map((gain) => gain.name), losses: move.losses.map((loss) => loss.name) }

/** A Lokhust Lord's wargear group: two pieces, either of which comes on top of what the model holds. */
const addOn = ({ chosen = '', room = 1, optional = true, options = ['Nanoscarab Amulet', 'Resurrection Orb'] } = {}): LoadoutChoice => ({
  ...group('gear', 'wargear', options, chosen),
  room,
  optional,
  addsOnly: true,
})
const withAddOn = (gear: LoadoutChoice = addOn()) => {
  const { model, choices } = lieutenant()
  const rows = [...model.rows, ...gear.options.map((option) => ({ choiceKey: 'gear', optionId: option.id, name: option.name }))]
  return { model: { ...model, rows }, choices: [...choices, gear] }
}
const addOnRow = (chosen: string, name: string) => {
  const { model, choices } = withAddOn(addOn({ chosen }))
  return weaponSwaps(model, choices, weapons).find((row) => row.name === name)!
}
const drawsWith = (gear: LoadoutChoice) => {
  const { model, choices } = withAddOn(gear)
  return drawsAsSwaps(model, choices)
}

const piece = (name: string, points = 0) => ({ name, count: 1, points })
/** A lone model starting with `fixed`, answering each of `choices`. */
const card = (fixed: string[], choices: LoadoutChoice[], counts: Record<string, number> = {}) => ({
  choices,
  model: {
    name: 'Lieutenant',
    fixed: fixed.map((name) => ({ name, count: counts[name] ?? 1 })),
    members: [{ id: 'lieutenant', choiceKey: null, baseCount: 1 }],
    rows: choices.flatMap((choice) => choice.options.map((option) => ({ choiceKey: choice.key, optionId: option.id, name: option.name }))),
  } satisfies LoadoutModel,
})

/** An Impulsor: a sponson swap, one of four arrays on top, and a heavy stubber that can join any of them. */
const impulsor = (arrays = '') => {
  const arrayGroup = {
    ...group('wargear', 'wargear', ['Bellicatus Missile Array', 'Orbital Comms Array', 'Ironhail Skytalon Array', 'Shield Dome'], arrays),
    addsOnly: true as const,
  }
  arrayGroup.options[1]!.points = 10
  const { model, choices } = card(
    ['Storm Bolters', 'Armoured Hull'],
    [
      group('sponsons', 'Storm Bolters', ['Fragstorm Grenade Launchers']),
      arrayGroup,
      { ...group('stubber', 'wargear', ['Ironhail Heavy Stubber']), addsOnly: true },
    ],
  )
  const impulsorWeapons = [
    ...[
      'Storm Bolters',
      'Fragstorm Grenade Launchers',
      'Bellicatus Missile Array',
      'Ironhail Skytalon Array',
      'Ironhail Heavy Stubber',
    ].map((name) => profile(name, 'Ranged Weapons')),
    profile('Armoured Hull', 'Melee Weapons'),
  ]
  return weaponSwaps(model, choices, impulsorWeapons)
}

describe('weapon swaps', () => {
  it('boxes each choice of an Impulsor under its rule, apart from what it carries', () => {
    expect(impulsor().map((row) => [row.name, row.box ? `${row.box.key}:${row.box.rule}` : null])).toEqual([
      ['Storm Bolters', 'sponsons:one'],
      ['Fragstorm Grenade Launchers', 'sponsons:one'],
      ['Ironhail Heavy Stubber', 'optional:optional'],
      ['Armoured Hull', null],
      ['Bellicatus Missile Array', 'wargear:upToOne'],
      ['Orbital Comms Array', 'wargear:upToOne'],
      ['Ironhail Skytalon Array', 'wargear:upToOne'],
      ['Shield Dome', 'wargear:upToOne'],
    ])
  })

  it('puts lone add-ons in one box', () => {
    const lone = (key: string, name: string) => ({ ...group(key, 'wargear', [name]), addsOnly: true as const })
    const { model, choices } = card(['Twin Heavy Bolter'], [lone('missile', 'Hunter-killer Missile'), lone('bolter', 'Storm Bolter')])
    const rows = weaponSwaps(model, choices, [
      profile('Hunter-killer Missile', 'Ranged Weapons'),
      profile('Storm Bolter', 'Ranged Weapons'),
    ])
    expect(rows.filter((row) => row.box).map((row) => row.box!.key)).toEqual(['optional', 'optional'])
  })

  it('prices each answer of a choice of one while another is taken', () => {
    expect(impulsor('Bellicatus Missile Array').find((row) => row.name === 'Orbital Comms Array')?.points).toBe(10)
  })

  it('reads a character whose other group only adds wargear', () => {
    expect(drawsWith(addOn())).toBe(true)
  })

  it('keeps the counted card for an add-on with room for several', () => {
    expect(drawsWith(addOn({ room: 2 }))).toBe(false)
  })

  it('keeps the counted card for an add-on the model must take', () => {
    expect(drawsWith(addOn({ optional: false }))).toBe(false)
  })

  it('keeps the counted card for an add-on that offers a weapon the model starts with', () => {
    expect(drawsWith(addOn({ options: ['Bolt Pistol', 'Resurrection Orb'] }))).toBe(false)
  })

  it('keeps the counted card for an add-on that offers a weapon another group gives', () => {
    expect(drawsWith(addOn({ options: ['Plasma Pistol', 'Resurrection Orb'] }))).toBe(false)
  })

  it('keeps the counted card for an add-on spelling its pieces "2 Bolt Pistol"', () => {
    expect(drawsWith(addOn({ options: ['2 Bolt Pistol', 'Resurrection Orb'] }))).toBe(false)
  })

  it('offers no move whose steps the unit refuses', () => {
    const { model, choices } = lieutenant()
    const refused = weaponSwaps(model, choices, weapons, (steps) => !steps.some(([, id]) => id === 'Plasma Pistol'))
    const row = refused.find((candidate) => candidate.name === 'Plasma Pistol')!
    expect([row.tap, row.ways]).toEqual([null, []])
  })

  it('lists an add-on piece under wargear', () => {
    expect(addOnRow('', 'Resurrection Orb').band).toBe('Wargear')
  })

  it('marks an add-on piece optional', () => {
    expect(addOnRow('', 'Resurrection Orb').optional).toBe(true)
  })

  it('lists an add-on weapon after the weapons the model holds', () => {
    const { model, choices } = withAddOn(addOn({ options: ['Grav-pistol'] }))
    const ranged = weaponSwaps(model, choices, [...weapons, profile('Grav-pistol', 'Ranged Weapons')]).filter(
      (row) => row.band === 'Ranged',
    )
    expect(ranged.at(-1)?.name).toBe('Grav-pistol')
  })

  it('puts an add-on piece down without taking another', () => {
    expect(said(addOnRow('Resurrection Orb', 'Resurrection Orb').tap)).toEqual({ gains: [], losses: ['Resurrection Orb'] })
  })

  it('reads a character whose groups name the weapons they replace, and nothing else', () => {
    const { model, choices } = lieutenant()
    expect(drawsAsSwaps(model, choices)).toBe(true)
    const other = group('other', 'wargear', ['Relic'])
    const rows = [...model.rows, { choiceKey: 'other', optionId: 'Relic', name: 'Relic' }]
    expect(drawsAsSwaps({ ...model, rows }, [...choices, other])).toBe(false)
  })

  it('says what a weapon only a set holds brings and takes away', () => {
    const { row } = rowsOf()
    expect(said(row('Neo-volkite Pistol').tap)).toEqual({
      gains: ['Master-crafted Power Weapon', 'Neo-volkite Pistol'],
      losses: ['Bolt Pistol', 'Master-crafted Bolter'],
    })
    expect(row('Storm Shield').optional).toBe(true)
  })

  it('asks which weapon a two-way swap stands in for', () => {
    const { row } = rowsOf()
    expect(row('Power Fist').tap).toBeNull()
    expect(row('Power Fist').slots.map((slot) => slot.group.gone[0])).toEqual(['Ceramite Fists', 'Master-crafted Bolter'])
  })

  it('breaks up a taken set the least way, handing back what it replaced', () => {
    const { row } = rowsOf({ pair: 'Master-crafted Power Weapon and Neo-volkite Pistol' })
    expect(said(row('Plasma Pistol').tap)).toEqual({
      gains: ['Bolt Pistol', 'Plasma Pistol'],
      losses: ['Master-crafted Power Weapon', 'Neo-volkite Pistol'],
    })
  })

  it('puts down only an extra when its taken row is pressed', () => {
    const { row } = rowsOf({ pair: 'Master-crafted Power Weapon and Neo-volkite Pistol and Storm Shield' })
    expect(said(row('Storm Shield').tap)).toEqual({ gains: [], losses: ['Storm Shield'] })
    expect(row('Neo-volkite Pistol').tap).toBeNull()
  })

  it('clears the answers in a move’s way before giving its own', () => {
    const { model, choices, row } = rowsOf({ pistol: 'Heavy Bolt Pistol' })
    expect(stepsFor(row('Neo-volkite Pistol').tap!, model, choices)).toEqual([
      ['pistol', ''],
      ['pair', 'Master-crafted Power Weapon and Neo-volkite Pistol'],
    ])
  })

  it('counts starting weapons held twice and offers another of one already held', () => {
    const choices = [group('launcher', 'Missile Launcher', ['Twin Cannon'], '', 'Knight')]
    const model: LoadoutModel = {
      name: 'Knight',
      fixed: [{ name: 'Twin Cannon', each: { knight: 1 } }, { name: 'Missile Launcher' }, { name: 'Heavy Stubber', each: { knight: 3 } }],
      members: [{ id: 'knight', choiceKey: null, baseCount: 1 }],
      rows: [{ choiceKey: 'launcher', optionId: 'Twin Cannon', name: 'Twin Cannon' }],
    }
    const rows = weaponSwaps(model, choices, weapons)
    const row = (name: string) => rows.find((candidate) => candidate.name === name)!
    expect(row('Heavy Stubber').count).toBe(3)
    expect(row('Twin Cannon').ways.map(said)).toEqual([{ gains: ['Twin Cannon'], losses: ['Missile Launcher'] }])
  })

  it('undoes a change by clearing before giving back', () => {
    const { choices } = lieutenant({ bolter: 'Plasma Pistol' })
    const before = new Map([
      ['pair', 'Master-crafted Power Weapon and Neo-volkite Pistol'],
      ['bolter', ''],
    ])
    expect(undoSteps(before, choices)).toEqual([
      ['bolter', ''],
      ['pair', 'Master-crafted Power Weapon and Neo-volkite Pistol'],
    ])
  })
  it('reads what a group replaces from VS Data where its name does not say', () => {
    const { model, choices } = card(
      ['Bolt Pistol'],
      [{ ...group('knives', 'Knives and Fists', ['Plasma Pistol']), replaces: [piece('Bolt Pistol')] }],
    )
    expect(said(weaponSwaps(model, choices, weapons).find((row) => row.name === 'Plasma Pistol')!.tap)?.losses).toEqual(['Bolt Pistol'])
  })

  it('prices a swap less the priced piece it takes away', () => {
    const pistol = { ...group('pistol', 'Bolt Pistol', ['Heavy Bolt Pistol']), replaces: [piece('Bolt Pistol', 5)] }
    const { model, choices } = card(['Bolt Pistol'], [{ ...pistol, options: pistol.options.map((option) => ({ ...option, points: 15 })) }])
    expect(weaponSwaps(model, choices, weapons).find((row) => row.name === 'Heavy Bolt Pistol')!.tap?.points).toBe(10)
  })

  it('draws a piece that only comes and goes with a weapon on that weapon’s row', () => {
    const { model, choices } = card(
      ['Bolt Pistol', 'Storm Shield'],
      [
        { ...group('both', 'Bolt Pistol and Storm Shield', ['Plasma Pistol']), replaces: [piece('Bolt Pistol'), piece('Storm Shield')] },
        { ...group('pistol', 'Bolt Pistol', ['Heavy Bolt Pistol']), replaces: [piece('Bolt Pistol')] },
      ],
    )
    expect(weaponSwaps(model, choices, weapons).map((row) => row.name)).toEqual([
      'Bolt Pistol and Storm Shield',
      'Heavy Bolt Pistol and Storm Shield',
      'Plasma Pistol',
    ])
  })
  it('keeps a piece held more often than the weapon it goes with on a row of its own', () => {
    const { model, choices } = card(
      ['Bolt Pistol', 'Storm Shield'],
      [{ ...group('both', 'Bolt Pistol and Storm Shield', ['Plasma Pistol']), replaces: [piece('Bolt Pistol'), piece('Storm Shield')] }],
      { 'Storm Shield': 2 },
    )
    expect(weaponSwaps(model, choices, weapons).find((row) => row.name === 'Storm Shield')?.count).toBe(2)
  })
  it('draws two pieces that only go together on one row', () => {
    const { model, choices } = card(
      ['Bolt Pistol', 'Storm Shield'],
      [{ ...group('both', 'Bolt Pistol and Storm Shield', ['Plasma Pistol']), replaces: [piece('Bolt Pistol'), piece('Storm Shield')] }],
    )
    expect(weaponSwaps(model, choices, weapons).map((row) => row.name)).toContain('Bolt Pistol and Storm Shield')
  })

  it('draws an option whose pieces only ever come together on the weapon’s row', () => {
    const { model, choices } = card(
      ['Twin Lightning Claws'],
      [
        {
          ...group('claws', 'Twin Lightning Claws', ['Storm Shield and Thunder Hammer'], '', 'Terminator Sergeant'),
          replaces: [piece('Twin Lightning Claws')],
        },
      ],
    )
    const melee = [...weapons, profile('Twin Lightning Claws', 'Melee Weapons'), profile('Thunder Hammer', 'Melee Weapons')]
    expect(weaponSwaps(model, choices, melee).map((row) => row.name)).toEqual(['Twin Lightning Claws', 'Thunder Hammer and Storm Shield'])
  })

  it('gives back a starting weapon by putting down the set that took it', () => {
    const { row } = rowsOf({ pair: 'Master-crafted Power Weapon and Neo-volkite Pistol' })
    expect(said(row('Master-crafted Bolter').tap)).toEqual({
      gains: ['Bolt Pistol', 'Master-crafted Bolter'],
      losses: ['Master-crafted Power Weapon', 'Neo-volkite Pistol'],
    })
  })
})
