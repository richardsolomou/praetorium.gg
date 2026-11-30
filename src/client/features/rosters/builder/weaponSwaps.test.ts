import { describe, expect, it } from 'vitest'
import type { LoadoutChoice, LoadoutModel, WeaponProfileData } from './loadoutModel'
import { drawsAsSwaps, stepsFor, type SwapRow, undoSteps, weaponSwaps } from './weaponSwaps'

/** A group as VS Data names it: the model, then the weapons it replaces. */
const group = (key: string, gone: string, options: string[], chosen = ''): LoadoutChoice => ({
  key,
  name: `Lieutenant ${gone}`,
  chosen,
  optional: true,
  carried: false,
  room: 1,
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
    fixed: [{ name: 'Bolt Pistol' }, { name: 'Ceramite Fists' }, { name: 'Master-crafted Bolter' }],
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

describe('weapon swaps', () => {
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
})
