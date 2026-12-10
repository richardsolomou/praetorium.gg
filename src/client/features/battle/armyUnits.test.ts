import { describe, expect, it } from 'vitest'
import type { UnitState } from '../../../core/battle'
import { armyShelves } from './armyUnits'

const unit = (overrides: Partial<UnitState> & Pick<UnitState, 'key'>): UnitState => ({
  name: overrides.key,
  points: 100,
  models: 5,
  destroyed: false,
  deployed: true,
  formation: 'battlefield',
  alive: overrides.models ?? 5,
  damage: 0,
  ...overrides,
})

describe('armyShelves', () => {
  it('reads the army on the shelves a roster is read by, in that order', () => {
    const units = [unit({ key: 'a', group: 'vehicle' }), unit({ key: 'b', group: 'character' })]
    expect(armyShelves(units, true).map((shelf) => shelf.id)).toEqual(['character', 'vehicle'])
  })

  it('omits a shelf nothing is left on', () => {
    expect(armyShelves([unit({ key: 'a', group: 'vehicle' })], true).map((shelf) => shelf.plural)).toEqual(['Vehicles'])
  })

  it('takes a destroyed unit off its shelf', () => {
    const units = [unit({ key: 'a', group: 'vehicle' }), unit({ key: 'b', group: 'vehicle', destroyed: true, alive: 0 })]
    expect(armyShelves(units, true).flatMap((shelf) => shelf.entries.flat().map((entry) => entry.key))).toEqual(['a'])
  })

  it('shelves a unit whose group the log never recorded with the other datasheets', () => {
    expect(armyShelves([unit({ key: 'a' })], true).map((shelf) => shelf.id)).toEqual(['other'])
  })

  it('draws a leader inside the unit it joined', () => {
    const units = [
      unit({ key: 'squad', group: 'battleline' }),
      unit({ key: 'lord', group: 'character', attachedTo: 'squad', joined: [{ label: 'Leading', name: 'squad' }] }),
    ]
    expect(armyShelves(units, true).map((shelf) => shelf.entries.map((members) => members.map((entry) => entry.key)))).toEqual([
      [['squad', 'lord']],
    ])
  })

  it('keeps a destroyed bodyguard on its shelf with the characters who joined it while one of them stands', () => {
    const units = [
      unit({ key: 'immortals', group: 'battleline', destroyed: true, alive: 0 }),
      unit({ key: 'plasmancer', group: 'character', attachedTo: 'immortals' }),
      unit({ key: 'warden', group: 'character', attachedTo: 'immortals' }),
    ]
    const shelves = armyShelves(units, true)
    expect(shelves.map((shelf) => [shelf.id, shelf.entries.map((members) => members.map((entry) => entry.key))])).toEqual([
      ['battleline', [['immortals', 'plasmancer', 'warden']]],
    ])
  })

  it('keeps a destroyed Command Squad and its bodyguard in place while the Loyal Protector who joined the squad stands', () => {
    const units = [
      unit({ key: 'veterans', group: 'infantry', destroyed: true, alive: 0 }),
      unit({ key: 'command', group: 'infantry', attachedTo: 'veterans', destroyed: true, alive: 0 }),
      unit({ key: 'protector', group: 'character', attachedTo: 'command' }),
    ]
    expect(armyShelves(units, true).map((shelf) => [shelf.id, shelf.entries.map((members) => members.map((entry) => entry.key))])).toEqual([
      ['infantry', [['veterans', 'command', 'protector']]],
    ])
  })

  it('takes an attached unit off its shelf once everyone in it is destroyed', () => {
    const units = [
      unit({ key: 'immortals', group: 'battleline', destroyed: true, alive: 0 }),
      unit({ key: 'plasmancer', group: 'character', attachedTo: 'immortals', destroyed: true, alive: 0 }),
    ]
    expect(armyShelves(units, true)).toEqual([])
  })

  it('leaves a destroyed unit off the shelves when its attachment loops back, as a loop stands each unit alone', () => {
    const units = [
      unit({ key: 'a', group: 'battleline', attachedTo: 'b', destroyed: true, alive: 0 }),
      unit({ key: 'b', group: 'character', attachedTo: 'a' }),
    ]
    expect(armyShelves(units, true).flatMap((shelf) => shelf.entries.flat().map((entry) => entry.key))).toEqual(['b'])
  })

  it('puts the Warlord first on its shelf only when it leads the side', () => {
    const units = [
      unit({ key: 'a', name: 'Apothecary', group: 'character' }),
      unit({ key: 'z', name: 'Zephyr', group: 'character', warlord: true }),
    ]
    const order = (leads: boolean) => armyShelves(units, leads)[0]!.entries.map(([host]) => host!.key)
    expect([order(true), order(false)]).toEqual([
      ['z', 'a'],
      ['a', 'z'],
    ])
  })
})
