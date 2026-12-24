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

  it('puts the second half of a split unit straight after its first, whichever half the Warlord leads', () => {
    const half = (place: number, at: 1 | 2, overrides: Partial<UnitState> = {}) =>
      unit({
        key: at === 1 ? `${place}-squad` : `${place}-half-2`,
        name: `Squad, half ${at}`,
        group: 'battleline',
        splitFrom: { key: `${place}-squad` },
        ...overrides,
      })
    const order = (units: UnitState[]) => armyShelves(units, true)[0]!.entries.map((members) => members.map((entry) => entry.key))
    // Two squads of one name, both split, so their names alone would put the first halves together.
    const [first, other] = [half(0, 1), half(1, 1)]
    const captain = unit({ key: '2-captain', group: 'character', warlord: true, attachedTo: '1-half-2' })
    expect(order([first, other, captain, half(0, 2), half(1, 2)])).toEqual([
      ['1-squad'],
      ['1-half-2', '2-captain'],
      ['0-squad'],
      ['0-half-2'],
    ])
    // A half whose other half is destroyed keeps its own place.
    expect(order([half(0, 1, { destroyed: true, alive: 0 }), unit({ key: 'a', name: 'Aa', group: 'battleline' }), half(0, 2)])).toEqual([
      ['a'],
      ['0-half-2'],
    ])
  })
})
