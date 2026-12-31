import { describe, expect, it } from 'vitest'
import type { LoadoutChoice, LoadoutModel } from './loadoutModel'
import { type CardEntry, choiceCard, moveTo, oneMore, squadLoadout, stepsFor, twinNotes, weaponSlots } from './loadoutChoices'

const SPECIALS = ['Flamer', 'Grenade Launcher', 'Meltagun']

/** Ten troopers whose Lasguns give way to one of each special weapon, two in all for every ten models, as VS Data caps them. */
const squad = (taken: Record<string, number> = {}) => {
  const choice: LoadoutChoice = {
    key: 'specials',
    name: 'Trooper Lasgun',
    chosen: '',
    optional: true,
    carried: false,
    room: 2,
    ownSlot: true,
    uniform: false,
    owner: null,
    replaces: [{ name: 'Lasgun', count: 1, points: 0 }],
    caps: [
      ...SPECIALS.map((id) => ({ choices: [id], max: 1, each: 1, perModels: 10 })),
      { choices: SPECIALS, max: 2, each: 2, perModels: 10 },
    ],
    options: SPECIALS.map((name) => ({ id: name, name, points: 0, count: taken[name] ?? 0, min: 0, max: 1 })),
  }
  const model: LoadoutModel = {
    name: 'Trooper',
    fixed: [{ name: 'Lasgun', count: 10 }],
    members: [{ id: 'trooper', choiceKey: null, baseCount: 10 }],
    rows: choice.options.map((option) => ({ choiceKey: choice.key, optionId: option.id, name: option.name })),
  }
  return { choice, model }
}

/** A lone model's group with room for one answer, replacing `replaces` or, with none, only adding. */
const group = (key: string, replaces: string[], options: string[], chosen = ''): LoadoutChoice => ({
  key,
  name: key,
  chosen,
  optional: true,
  carried: false,
  room: 1,
  ownSlot: true,
  uniform: false,
  owner: null,
  ...(replaces.length ? {} : { addsOnly: true as const }),
  replaces: replaces.map((name) => ({ name, count: 1, points: 0 })),
  options: options.map((name) => ({ id: name, name, points: 0, count: chosen === name ? 1 : 0, min: 0, max: 1 })),
})

/** A lone model starting with `fixed`, VS Data counting a weapon an answer has taken away as no longer held. */
const loneModel = (fixed: string[], choices: LoadoutChoice[]): LoadoutModel => ({
  name: 'Model',
  fixed: fixed.map((name) => ({
    name,
    count: choices.some((choice) => choice.chosen && choice.replaces?.some((piece) => piece.name === name)) ? 0 : 1,
  })),
  members: [{ id: 'model', choiceKey: null, baseCount: 1 }],
  rows: choices.flatMap((choice) => choice.options.map((option) => ({ choiceKey: choice.key, optionId: option.id, name: option.name }))),
})

/** Each entry as its kind and name, a box with the line it says and its rows. */
const read = (entries: CardEntry[]) =>
  entries.map((entry) =>
    entry.kind === 'box'
      ? [
          entry.box.line.text,
          [
            ...entry.box.standing.map((standing) => standing.name),
            ...entry.box.groups.flatMap(({ rows }) => rows.map(({ option }) => option.name)),
          ],
        ]
      : [entry.kind, entry.kind === 'standing' ? entry.standing.name : entry.name],
  )

const lieutenant = (answers: Record<string, string> = {}) => {
  const choices = [
    group('pistol', ['Bolt Pistol'], ['Heavy Bolt Pistol'], answers.pistol),
    group(
      'all',
      ['Bolt Pistol', 'Ceramite Fists', 'Master-crafted Bolter'],
      ['2× Master-crafted Power Weapon and Neo-volkite Pistol'],
      answers.all,
    ),
    group('pair', ['Bolt Pistol', 'Master-crafted Bolter'], ['Master-crafted Power Weapon and Neo-volkite Pistol'], answers.pair),
    group('fists', ['Ceramite Fists'], ['Power Fist', 'Master-crafted Power Weapon'], answers.fists),
    group('bolter', ['Master-crafted Bolter'], ['Master-crafted Power Weapon', 'Plasma Pistol', 'Power Fist'], answers.bolter),
  ]
  return { choices, model: loneModel(['Bolt Pistol', 'Ceramite Fists', 'Master-crafted Bolter'], choices) }
}

describe('choice card', () => {
  it('leaves the weapons a swap replaces as a counted set outside its box, as the card always has', () => {
    const choices = [group('weapons', ['2 Combi-bolter'], ['2 Heavy flamer'])]
    const model = { ...loneModel([], choices), fixed: [{ name: 'Combi-bolter', count: 2 }] }

    expect(read(choiceCard(model, choices))).toEqual([
      ['carried', 'Combi-bolter'],
      ['In place of 2 Combi-bolter', ['2 Heavy flamer']],
    ])
  })

  it('says no place in a box whose choices fill different places, keeping its choices in order', () => {
    const choices = [{ ...group('pintle', [], ['Storm bolter']), slotLabel: 'Pintle' }, group('missile', [], ['Hunter-killer missile'])]
    const box = choiceCard(loneModel(['Hull'], choices), choices).find((entry) => entry.kind === 'box')
    const groups = box?.kind === 'box' ? box.box.groups : []

    expect([
      box?.kind === 'box' ? box.box.line.label : 'no box',
      ...groups.map(({ line, rows }) => [line?.label, rows.map(({ option }) => option.name)]),
    ]).toEqual([undefined, [undefined, ['Storm bolter']], [undefined, ['Hunter-killer missile']]])
  })
  it('lists what an Impulsor carries, then boxes each of its choices under what it allows', () => {
    const choices = [
      group('sponsons', ['Storm Bolters'], ['Fragstorm Grenade Launchers']),
      group('arrays', [], ['Bellicatus Missile Array', 'Orbital Comms Array', 'Ironhail Skytalon Array', 'Shield Dome']),
      group('stubber', [], ['Ironhail Heavy Stubber']),
    ]
    expect(read(choiceCard(loneModel(['Storm Bolters', 'Armoured Hull'], choices), choices))).toEqual([
      ['carried', 'Armoured Hull'],
      ['One of these', ['Storm Bolters', 'Fragstorm Grenade Launchers']],
      ['Up to one of these', ['Bellicatus Missile Array', 'Orbital Comms Array', 'Ironhail Skytalon Array', 'Shield Dome']],
      ['Optional', ['Ironhail Heavy Stubber']],
    ])
  })

  it('gives each of a Lieutenant’s weapons a box, and the swaps of several weapons boxes of their own', () => {
    const { choices, model } = lieutenant()
    expect(read(choiceCard(model, choices))).toEqual([
      ['One of these', ['Bolt Pistol', 'Heavy Bolt Pistol']],
      ['One of these', ['Ceramite Fists', 'Power Fist', 'Master-crafted Power Weapon']],
      ['One of these', ['Master-crafted Bolter', 'Master-crafted Power Weapon', 'Plasma Pistol', 'Power Fist']],
      ['In place of Bolt Pistol, Ceramite Fists and Master-crafted Bolter', ['2× Master-crafted Power Weapon and Neo-volkite Pistol']],
      ['In place of Bolt Pistol and Master-crafted Bolter', ['Master-crafted Power Weapon and Neo-volkite Pistol']],
    ])
  })

  it('puts a taken set down before swapping one of the weapons it replaced', () => {
    const { choices, model } = lieutenant({ pair: 'Master-crafted Power Weapon and Neo-volkite Pistol' })
    const card = choiceCard(model, choices)
    const bolter = card.flatMap((entry) => (entry.kind === 'box' ? entry.box.groups : [])).find(({ choice }) => choice.key === 'bolter')!
    expect(stepsFor(bolter, 'Plasma Pistol', card)).toEqual([
      ['pair', ''],
      ['bolter', 'Plasma Pistol'],
    ])
  })

  it('says which set took a weapon’s place in its box', () => {
    const { choices, model } = lieutenant({ pair: 'Master-crafted Power Weapon and Neo-volkite Pistol' })
    const boxes = choiceCard(model, choices).flatMap((entry) => (entry.kind === 'box' ? [entry.box] : []))
    expect(boxes.find((box) => box.key === 'weapon:Master-crafted Bolter')?.replacedBy).toEqual([
      'Master-crafted Power Weapon and Neo-volkite Pistol',
    ])
  })

  it('counts the few who swap apart from the squad’s whole swap', () => {
    const { choice, model } = squad()
    const shields: LoadoutChoice = {
      ...choice,
      room: 10,
      replaces: [{ name: 'Lasgun', count: 1, points: 0 }],
      caps: [{ choices: ['Plasma pistol'], max: 2, each: 2, perModels: 5 }],
      options: [
        { id: 'Combat Shield', name: 'Combat Shield', points: 0, count: 0, min: 0, max: 10, wholeSquad: true },
        { id: 'Plasma pistol', name: 'Plasma pistol', points: 0, count: 0, min: 0, max: 2 },
      ],
    }
    const rows = shields.options.map((option) => ({ choiceKey: shields.key, optionId: option.id, name: option.name }))
    const box = choiceCard({ ...model, rows }, [shields]).find((entry) => entry.kind === 'box')
    expect(box?.kind === 'box' && [box.box.line.text, box.box.groups[0]!.line?.text]).toEqual([
      'One of these',
      'In place of Lasgun · up to 2 per 5 models',
    ])
  })

  it('draws a starting weapon in the box of the only group that replaces it', () => {
    const { choice, model } = squad()
    const box = choiceCard(model, [choice]).find((entry) => entry.kind === 'box')
    expect(box?.kind === 'box' && box.box.standing.map((standing) => standing.name)).toEqual(['Lasgun'])
  })

  it('keeps a weapon only a set replaces out of any box', () => {
    const { choice, model } = squad()
    const both: LoadoutChoice = {
      ...choice,
      key: 'both',
      replaces: [
        { name: 'Lasgun', count: 1, points: 0 },
        { name: 'Bayonet', count: 1, points: 0 },
      ],
      caps: [],
    }
    const bayonet: LoadoutChoice = { ...choice, key: 'bayonet', replaces: [{ name: 'Bayonet', count: 1, points: 0 }], caps: [] }
    const fixed = [...model.fixed, { name: 'Bayonet', count: 10 }]
    const rows = [both, bayonet].flatMap((candidate) =>
      candidate.options.map((option) => ({ choiceKey: candidate.key, optionId: option.id, name: option.name })),
    )
    const entries = choiceCard({ ...model, fixed, rows }, [both, bayonet])
    expect(entries.map((entry) => (entry.kind === 'box' ? entry.box.key : entry.kind))).toEqual(['standing', 'weapon:Bayonet', 'both'])
  })

  it('reads two weapons one group only replaces together as one row', () => {
    const { choice, model } = squad()
    const pair: LoadoutChoice = {
      ...choice,
      replaces: [
        { name: 'Lasgun', count: 1, points: 0 },
        { name: 'Bayonet', count: 1, points: 0 },
      ],
    }
    const box = choiceCard({ ...model, fixed: [...model.fixed, { name: 'Bayonet', count: 10 }] }, [pair]).find(
      (entry) => entry.kind === 'box',
    )
    expect(box?.kind === 'box' && box.box.standing.map((standing) => standing.name)).toEqual(['Lasgun and Bayonet'])
  })

  it('keeps what a model holds beyond what a swap of two weapons takes, as a Telemon’s second projector', () => {
    const choices = [group('guns', ['Dual Caestus Fists', 'Twin Neutronium Cascade Projector'], ['Adrathic Desolator and Caestus Fist'])]
    const model = loneModel(['Dual Caestus Fists', 'Twin Neutronium Cascade Projector'], choices)
    const fixed = model.fixed.map((piece) => (piece.name === 'Dual Caestus Fists' ? piece : { ...piece, count: 2 }))
    expect(read(choiceCard({ ...model, fixed }, choices))).toEqual([
      ['carried', 'Twin Neutronium Cascade Projector'],
      ['One of these', ['Dual Caestus Fists and Twin Neutronium Cascade Projector', 'Adrathic Desolator and Caestus Fist']],
    ])
  })

  it('says a squad’s caps once, before the first press', () => {
    const { choice, model } = squad()
    const box = choiceCard(model, [choice]).find((entry) => entry.kind === 'box')
    expect(box?.kind === 'box' && box.box.line.text).toBe('One of these each · 1 of each, 2 in all per 10 models')
  })

  it('takes no more once the group is full, rather than trading one away', () => {
    const taken = { Flamer: 1, 'Grenade Launcher': 1, Meltagun: 0 }
    expect(oneMore(squad(taken).choice, squad(taken).choice.options[2]!)(taken)).toBeNull()
  })
})

describe('one option offered in place of a weapon and on top of it, as a Tempestus Scion’s Medi-pack', () => {
  const scion = (taken: '' | 'loadout' | 'wargear' = '') => {
    const swap = group('loadout', ['Hot-shot lasgun'], ['Flamer', 'Medi-pack'], taken === 'loadout' ? 'Medi-pack' : '')
    const addOn = group('wargear', [], ['Regimental Standard', 'Medi-pack'], taken === 'wargear' ? 'Medi-pack' : '')
    return twinNotes(choiceCard(loneModel(['Hot-shot lasgun'], [swap, addOn]), [swap, addOn]))
  }

  it('says the swap goes without the weapon', () => {
    expect(scion().get('loadout/Medi-pack')?.form).toBe('Without Hot-shot lasgun')
  })

  it('says the add-on keeps it', () => {
    expect(scion().get('wargear/Medi-pack')?.form).toBe('Keeps Hot-shot lasgun')
  })

  it('says the add-on is out of reach because the swap holds it', () => {
    expect(scion('loadout').get('wargear/Medi-pack')?.taken).toBe('Already taken, without Hot-shot lasgun')
  })

  it('says its rules once, under the form taken', () => {
    expect(scion('wargear').get('loadout/Medi-pack')?.rules).toBe(false)
  })

  it('says its rules under the add-on while neither form is taken', () => {
    expect(scion().get('wargear/Medi-pack')?.rules).toBe(true)
  })

  it('leaves an option offered once alone', () => {
    expect(scion().has('loadout/Flamer')).toBe(false)
  })
  const twoSwaps = () => {
    const rifle = group('loadout', ['Hot-shot lasgun'], ['Medi-pack'])
    const pistol = group('pistol', ['Hot-shot laspistol'], ['Medi-pack'])
    const addOn = group('wargear', [], ['Medi-pack'])
    return twinNotes(choiceCard(loneModel(['Hot-shot lasgun', 'Hot-shot laspistol'], [rifle, pistol, addOn]), [rifle, pistol, addOn]))
  }

  it('says each swap goes without its own weapon', () => {
    expect(twoSwaps().get('pistol/Medi-pack')?.form).toBe('Without Hot-shot laspistol')
  })

  it('says the add-on keeps every weapon a swap would take', () => {
    expect(twoSwaps().get('wargear/Medi-pack')?.form).toBe('Keeps Hot-shot lasgun and Hot-shot laspistol')
  })
})

describe('a squad whose weapon swap and add-ons share each model, as a Tempestus Command Squad', () => {
  const VOX = 'Hot-shot laspistol and Master Vox'
  const MEDI = 'Hot-shot laspistol and Medi-pack'
  const STANDARD = 'Regimental Standard'
  const scions = (
    taken: { loadout?: Record<string, number>; wargear?: Record<string, number> } = {},
    shared = true,
    labels: { loadout?: string; wargear?: string } = {},
  ) => {
    const options = (names: string[], counts: Record<string, number> = {}) =>
      names.map((name) => ({ id: name, name, points: 0, count: counts[name] ?? 0, min: 0, max: 1 }))
    const base = { chosen: '', optional: true, carried: false, room: 4, ownSlot: true as const, uniform: false, owner: null }
    const swap: LoadoutChoice = {
      ...base,
      key: 'loadout',
      name: 'loadout',
      replaces: [{ name: 'Hot-shot lasgun', count: 1, points: 0 }],
      caps: ['Meltagun', 'Plasma gun', VOX, MEDI].map((name) => ({ choices: [name], max: 1, each: 1 })),
      options: options(['Meltagun', 'Plasma gun', VOX, MEDI], taken.loadout),
      ...(shared ? { oneWith: ['wargear'] } : {}),
      ...(labels.loadout ? { slotLabel: labels.loadout } : {}),
    }
    const addOn: LoadoutChoice = {
      ...base,
      key: 'wargear',
      name: 'wargear',
      addsOnly: true,
      replaces: [],
      caps: [{ choices: [STANDARD], max: 1, each: 1 }],
      options: options([STANDARD, MEDI], taken.wargear),
      ...(shared ? { oneWith: ['loadout'] } : {}),
      ...(labels.wargear ? { slotLabel: labels.wargear } : {}),
    }
    const swapped = Object.values(taken.loadout ?? {}).reduce((total, n) => total + n, 0)
    const model: LoadoutModel = {
      name: 'Tempestus Scion',
      fixed: [
        { name: 'Close combat weapon', count: 4 },
        { name: 'Hot-shot lasgun', count: 4 - swapped },
      ],
      members: [{ id: 'scion', choiceKey: null, baseCount: 4 }],
      rows: [swap, addOn].flatMap((choice) =>
        choice.options.map((option) => ({ choiceKey: choice.key, optionId: option.id, name: option.name })),
      ),
    }
    const choices = [swap, addOn]
    return squadLoadout(choiceCard(model, choices), 4, (option) => option.name !== 'Meltagun' && option.name !== 'Plasma gun')
  }

  it('says on a specialist row the place of the form a press takes, or the form it is taken in', () => {
    const labels = { loadout: 'Special weapons', wargear: 'Support gear' }
    const medic = (taken: Parameters<typeof scions>[0]) =>
      scions(taken, true, labels)?.specials.find(({ option }) => option.name === MEDI)?.label

    expect([medic({}), medic({ loadout: { [MEDI]: 1 } }), medic({ wargear: { [MEDI]: 1 } })]).toEqual([
      'Support gear',
      'Special weapons',
      'Support gear',
    ])
  })

  it('counts the Scions keeping their lasgun apart from the Standard bearer', () => {
    expect(scions({ loadout: { 'Plasma gun': 1 }, wargear: { [STANDARD]: 1 } })?.weapon.count).toBe(2)
  })

  it('offers only plain weapons in place of the lasgun', () => {
    expect(scions()?.weapons.map(({ option }) => option.name)).toEqual(['Meltagun', 'Plasma gun'])
  })

  it('gives each specialist one row, the medi-pack once', () => {
    expect(scions()?.specials.map(({ option }) => option.name)).toEqual([VOX, MEDI, STANDARD])
  })

  it('says the medi-pack keeps the lasgun when taken as an add-on', () => {
    expect(scions({ wargear: { [MEDI]: 1 } })?.specials.find(({ option }) => option.name === MEDI)?.form).toBe('addOn')
  })

  it('says a swap of one of each weapon once', () => {
    expect(scions()?.header.text).toBe('In place of Hot-shot lasgun · 1 of each')
  })

  it('leaves a squad whose add-ons come on top of its swaps as it is', () => {
    expect(scions({}, false)).toBeNull()
  })

  it('moves a group of Scions to another weapon', () => {
    expect(moveTo('Plasma gun', 'Meltagun')({ 'Plasma gun': 1, Meltagun: 0 })).toEqual({ 'Plasma gun': 0, Meltagun: 1 })
  })
})

describe('a squad whose specialist counts among its swapped weapons, as a Deathwing Terminator Squad’s cyclone', () => {
  const CYCLONE = 'Cyclone Missile Launcher'
  const terminators = (plasma = 0, cyclones = 0) => {
    const joint = [{ choices: ['Assault Cannon', 'Plasma Cannon', CYCLONE], max: 2 }]
    const base = { chosen: '', optional: true, carried: false, room: 9, ownSlot: true as const, uniform: false, owner: null, joint }
    const swap: LoadoutChoice = {
      ...base,
      key: 'loadout',
      name: 'loadout',
      replaces: [{ name: 'Storm Bolter', count: 1, points: 0 }],
      caps: [{ choices: ['Assault Cannon', 'Plasma Cannon'], max: 2, each: 1, perModels: 5 }],
      options: [
        { id: 'Assault Cannon', name: 'Assault Cannon', points: 0, count: 0, min: 0, max: 2 - plasma - cyclones },
        { id: 'Plasma Cannon', name: 'Plasma Cannon', points: 0, count: plasma, min: 0, max: 2 - cyclones },
      ],
      oneWith: ['wargear'],
    }
    // The cyclone's own maximum shrinks as heavy weapons fill the limit it shares with them.
    const addOn: LoadoutChoice = {
      ...base,
      key: 'wargear',
      name: 'wargear',
      addsOnly: true,
      replaces: [],
      options: [{ id: CYCLONE, name: CYCLONE, points: 10, count: cyclones, min: 0, max: 2 - plasma }],
      oneWith: ['loadout'],
    }
    const model: LoadoutModel = {
      name: 'Deathwing Terminator',
      fixed: [{ name: 'Storm Bolter', count: 9 - plasma }],
      members: [{ id: 'terminator', choiceKey: null, baseCount: 9 }],
      rows: [swap, addOn].flatMap((choice) =>
        choice.options.map((option) => ({ choiceKey: choice.key, optionId: option.id, name: option.name })),
      ),
    }
    return squadLoadout(choiceCard(model, [swap, addOn]), 9, (option) => option.name === CYCLONE)
  }

  it('says the cyclone counts toward the swaps’ limit', () => {
    expect(terminators()?.header.text).toBe('In place of Storm Bolter · 1 in all per 5 models, counting Cyclone Missile Launcher')
  })

  it('meters the swaps and cyclones together', () => {
    expect(terminators(1, 1)?.header.taken).toBe(2)
  })

  it('keeps room for as many cyclones as the squad’s size allows while a heavy weapon is taken', () => {
    expect(terminators(1)?.specials[0]?.most).toBe(2)
  })
})

/** Each slot as what it holds, or None, and the names it offers in its place. */
const slotsRead = (entries: CardEntry[]) =>
  weaponSlots(entries, 1).slots.map((slot) => [slot.held?.name ?? 'None', slot.offers.map((offer) => offer.name)])

const PAIR = 'Master-crafted Power Weapon and Neo-volkite Pistol'
const ALL = '2× Master-crafted Power Weapon and Neo-volkite Pistol'

describe('weapon slots', () => {
  it('gives a lone model a slot per weapon it holds, each offering its swaps and the sets that replace it', () => {
    const { choices, model } = lieutenant()
    const card = choiceCard(model, choices)
    expect(slotsRead(card)).toEqual([
      ['Bolt Pistol', ['Heavy Bolt Pistol', ALL, PAIR]],
      ['Ceramite Fists', ['Power Fist', 'Master-crafted Power Weapon', ALL]],
      ['Master-crafted Bolter', ['Master-crafted Power Weapon', 'Plasma Pistol', 'Power Fist', ALL, PAIR]],
    ])
    expect(weaponSlots(card, 1).rest).toEqual([])
  })

  it('says what else a set replaces where it is offered', () => {
    const { choices, model } = lieutenant()
    const [pistol] = weaponSlots(choiceCard(model, choices), 1).slots
    expect(pistol!.offers.filter((offer) => offer.note).map((offer) => offer.note)).toEqual([
      'Also replaces Ceramite Fists and Master-crafted Bolter',
      'Also replaces Master-crafted Bolter',
    ])
  })

  it('says what the unit must hold for a swap to stay offered, in its menu and once taken', () => {
    // As a Terminator Pack Leader's: his Storm bolter gives way to an Assault cannon only once he takes a Chainfist.
    const cannonSlot = (cannon = '') => {
      const choices = [
        group('fist', ['Power weapon'], ['Chainfist'], 'Chainfist'),
        { ...group('cannon', ['Storm bolter'], ['Assault cannon'], cannon), prerequisites: ['Only for a unit that takes Chainfist.'] },
      ]
      const slot = weaponSlots(choiceCard(loneModel(['Power weapon', 'Storm bolter'], choices), choices), 1).slots.at(-1)!
      return [slot.held?.name, slot.offers.map(({ name, note }) => [name, note]), slot.prerequisites]
    }
    expect([cannonSlot(), cannonSlot('Assault cannon')]).toEqual([
      ['Storm bolter', [['Assault cannon', 'Only for a unit that takes Chainfist.']], undefined],
      ['Assault cannon', [['Storm bolter', undefined]], ['Only for a unit that takes Chainfist.']],
    ])
  })

  it('draws a taken set as one slot in place of the weapons it replaced, offering them back and their own swaps', () => {
    const { choices, model } = lieutenant({ pair: PAIR })
    const card = choiceCard(model, choices)
    expect(slotsRead(card)).toEqual([
      ['Ceramite Fists', ['Power Fist', 'Master-crafted Power Weapon', ALL]],
      [
        PAIR,
        ['Bolt Pistol and Master-crafted Bolter', 'Heavy Bolt Pistol', 'Master-crafted Power Weapon', 'Plasma Pistol', 'Power Fist', ALL],
      ],
    ])
    const set = weaponSlots(card, 1).slots[1]!
    expect(set.replaces).toEqual(['Bolt Pistol', 'Master-crafted Bolter'])
    expect(set.offers[0]!.steps).toEqual([['pair', '']])
  })

  it('puts down a swap a set would replace before taking the set', () => {
    const { choices, model } = lieutenant({ bolter: 'Plasma Pistol' })
    const slots = weaponSlots(choiceCard(model, choices), 1).slots
    expect([slots[2]!.held?.name, slots[2]!.offers.map((offer) => offer.name)]).toEqual([
      'Plasma Pistol',
      ['Master-crafted Bolter', 'Master-crafted Power Weapon', 'Power Fist', ALL, PAIR],
    ])
    expect(slots[0]!.offers.find((offer) => offer.name === PAIR)!.steps).toEqual([
      ['bolter', ''],
      ['pair', PAIR],
    ])
    expect(slots[2]!.offers[0]!.steps).toEqual([['bolter', '']])
  })

  it('offers a vehicle’s optional wargear from a slot starting on None, leaving what only adds as it is', () => {
    const choices = [
      group('sponsons', ['Storm Bolters'], ['Fragstorm Grenade Launchers']),
      group('arrays', [], ['Bellicatus Missile Array', 'Orbital Comms Array']),
      group('stubber', [], ['Ironhail Heavy Stubber']),
    ]
    const card = choiceCard(loneModel(['Storm Bolters', 'Armoured Hull'], choices), choices)
    expect(slotsRead(card)).toEqual([
      ['Storm Bolters', ['Fragstorm Grenade Launchers']],
      ['None', ['Bellicatus Missile Array', 'Orbital Comms Array']],
    ])
    expect(weaponSlots(card, 1).rest.map((entry) => (entry.kind === 'box' ? entry.box.line.text : entry.kind))).toEqual([
      'carried',
      'Optional',
    ])
  })

  it('names the place each slot fills, as a tank’s Sponsons', () => {
    const choices = [
      { ...group('sponsons', ['Storm Bolters'], ['Fragstorm Grenade Launchers']), slotLabel: 'Sponsons' },
      { ...group('arrays', [], ['Bellicatus Missile Array', 'Orbital Comms Array']), slotLabel: 'Hull' },
      group('gun', ['Twin Lascannon'], ['Twin Heavy Bolter']),
    ]
    const card = choiceCard(loneModel(['Storm Bolters', 'Twin Lascannon'], choices), choices)
    expect(weaponSlots(card, 1).slots.map(({ label, line }) => [label, line])).toEqual([
      ['Sponsons', undefined],
      [undefined, undefined],
      ['Hull', 'Up to one of these'],
    ])
  })

  it('lets a slot holding optional wargear put it down again', () => {
    const choices = [group('arrays', [], ['Bellicatus Missile Array', 'Orbital Comms Array'], 'Orbital Comms Array')]
    const [slot] = weaponSlots(choiceCard(loneModel([], choices), choices), 1).slots
    expect([slot!.held?.name, slot!.offers.map((offer) => [offer.name, offer.steps])]).toEqual([
      'Orbital Comms Array',
      [
        ['None', [['arrays', '']]],
        ['Bellicatus Missile Array', [['arrays', 'Bellicatus Missile Array']]],
      ],
    ])
  })

  it('takes a weapon one of a set’s weapons could swap to by putting the set down first', () => {
    const { choices, model } = lieutenant({ pair: PAIR })
    const set = weaponSlots(choiceCard(model, choices), 1).slots[1]!
    expect(set.offers.find((offer) => offer.name === 'Plasma Pistol')!.steps).toEqual([
      ['pair', ''],
      ['bolter', 'Plasma Pistol'],
    ])
  })

  it('offers a set that alone replaces the weapons it starts with once, as a Telemon’s guns', () => {
    const guns = ['Adrathic Desolator', 'Arachnus Storm Cannon']
    const choices = [group('gun', ['Dual Caestus Fists', 'Twin Neutronium Cascade Projectors'], guns)]
    const card = choiceCard(loneModel(['Dual Caestus Fists', 'Twin Neutronium Cascade Projectors'], choices), choices)
    expect(slotsRead(card)).toEqual([['Dual Caestus Fists and Twin Neutronium Cascade Projectors', guns]])
  })

  it('keeps a set a lone model counts in its box, out of the other weapons’ menus', () => {
    const mounts: LoadoutChoice = {
      ...group('mounts', ['Mount A', 'Mount B'], []),
      room: 2,
      options: [{ id: 'Bikes', name: 'Bikes', points: 0, count: 0, min: 0, max: 2 }],
    }
    const choices = [group('a', ['Mount A'], ['Lance']), mounts]
    const card = choiceCard(loneModel(['Mount A', 'Mount B'], choices), choices)
    expect(slotsRead(card)).toEqual([
      ['Mount B', []],
      ['Mount A', ['Lance']],
    ])
    expect(weaponSlots(card, 1).rest.map((entry) => entry.kind === 'box' && entry.box.key)).toEqual(['mounts'])
  })

  it('draws one of two identical weapons swapped beside the one still held, the swap offering it back', () => {
    const choices = [group('choppa', ['Slugga'], ['Choppa', 'Kustom Shoota'], 'Choppa')]
    const model = { ...loneModel(['Slugga'], choices), fixed: [{ name: 'Slugga', count: 1 }] }
    expect(slotsRead(choiceCard(model, choices))).toEqual([
      ['Slugga', []],
      ['Choppa', ['Slugga', 'Kustom Shoota']],
    ])
  })

  it('keeps the slot and swaps of a weapon a counted set took, saying what took it', () => {
    const mounts: LoadoutChoice = {
      ...group('mounts', ['Mount A', 'Mount B'], []),
      room: 2,
      options: [{ id: 'Bikes', name: 'Bikes', points: 0, count: 1, min: 0, max: 2 }],
    }
    const choices = [group('a', ['Mount A'], ['Lance']), mounts]
    const model = { ...loneModel(['Mount A', 'Mount B'], choices), fixed: ['Mount A', 'Mount B'].map((name) => ({ name, count: 0 })) }
    const { slots } = weaponSlots(choiceCard(model, choices), 1)
    expect(slots.map(({ held, line, offers }) => [held?.name, line, offers.map(({ name }) => name)])).toEqual([
      ['Mount A', 'Replaced by Bikes', ['Lance']],
    ])
  })

  it('keeps offering a set from menus while a counted set holds the same weapons, putting the counted one down first', () => {
    const mounts: LoadoutChoice = {
      ...group('mounts', ['Mount A', 'Mount B'], []),
      room: 2,
      options: [{ id: 'Bikes', name: 'Bikes', points: 0, count: 1, min: 0, max: 2 }],
    }
    const choices = [mounts, group('steed', ['Mount A', 'Mount B'], ['Steed'])]
    const model = { ...loneModel(['Mount A', 'Mount B'], choices), fixed: ['Mount A', 'Mount B'].map((name) => ({ name, count: 0 })) }
    const { slots } = weaponSlots(choiceCard(model, choices), 1)
    expect(slots.map(({ held, line, offers }) => [held?.name, line, offers.map(({ name }) => name)])).toEqual([
      ['Mount A', 'Replaced by Bikes', ['Steed']],
      ['Mount B', 'Replaced by Bikes', ['Steed']],
    ])
    expect(slots[0]!.offers[0]!.steps).toEqual([
      ['mounts', ''],
      ['steed', 'Steed'],
    ])
  })

  it('leaves a squad’s card to its boxes', () => {
    const { choice, model } = squad()
    const card = choiceCard(model, [choice])
    expect(weaponSlots(card, 10)).toEqual({ slots: [], rest: card })
  })
})

const OVERLORD = 'necrons.overlord.'
const OVERLORD_CHOICE = `${OVERLORD}overlord-tachyon-arrow-and-overlords-blade`

/** The Overlord's blade and arrow, which VS Data swaps for each of two weapons alone or with a Resurrection Orb. */
const overlord = (taken = '') => {
  const options = [
    ['staff-of-light', 'Staff of light', 0],
    ['voidscythe', 'Voidscythe', 5],
    ['resurrection-orb-and-staff-of-light', 'Resurrection Orb and Staff of light', 15],
    ['resurrection-orb-and-voidscythe', 'Resurrection Orb and Voidscythe', 20],
  ] as const
  const choice: LoadoutChoice = {
    ...group(OVERLORD_CHOICE, ['Overlord’s blade', 'Tachyon arrow'], [], taken && `${OVERLORD}${taken}`),
    options: options.map(([id, name, points]) => ({ id: `${OVERLORD}${id}`, name, points, count: id === taken ? 1 : 0, min: 0, max: 1 })),
  }
  return choiceCard(loneModel(['Overlord’s blade', 'Tachyon arrow'], [choice]), [choice])
}

describe('the Overlord’s slot', () => {
  it('offers its weapons without the Orb VS Data pairs them with, which it carries as a toggle of its own', () => {
    const [slot] = weaponSlots(overlord(), 1, { orb: true }).slots
    expect([slot!.held?.name, slot!.offers.map(({ name }) => name), slot!.orb]).toEqual([
      'Overlord’s blade and Tachyon arrow',
      ['Staff of light', 'Voidscythe'],
      { taken: false },
    ])
  })

  it('keeps the Orb when the weapon it comes with is changed, and puts it down on its own', () => {
    const [slot] = weaponSlots(overlord('resurrection-orb-and-staff-of-light'), 1, { orb: true }).slots
    expect([slot!.held?.name, slot!.replaces, slot!.offers.map(({ name, steps }) => [name, steps])]).toEqual([
      'Staff of light',
      ['Overlord’s blade and Tachyon arrow'],
      [
        ['Overlord’s blade and Tachyon arrow', [[OVERLORD_CHOICE, '']]],
        ['Voidscythe', [[OVERLORD_CHOICE, `${OVERLORD}resurrection-orb-and-voidscythe`]]],
      ],
    ])
    // A weapon held with the Orb is still held, so its card is marked as picked.
    expect(slot!.held?.count).toBe(1)
    expect(slot!.orb).toEqual({ taken: true, points: 15, steps: [[OVERLORD_CHOICE, `${OVERLORD}staff-of-light`]] })
  })

  it('offers every VS Data answer where the Orb is not drawn apart', () => {
    const [slot] = weaponSlots(overlord(), 1).slots
    expect([slot!.offers.length, slot!.orb]).toEqual([4, undefined])
  })
})
