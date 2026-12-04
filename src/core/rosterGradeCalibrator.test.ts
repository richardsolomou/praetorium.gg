import { describe, expect, it } from 'vitest'
import { calibrate, calibrationLists, MIN_PEERS, quantiles } from './rosterGradeCalibrator'
import { placement, type GradedUnit } from './rosterGrades'

const unit = (index: number): GradedUnit => ({
  name: `Unit ${index}`,
  points: 60 + ((index * 37) % 200),
  models: 5,
  move: 6,
  objectiveControl: index % 12,
  deepStrike: index % 5 === 0,
  infiltrators: false,
  scouts: 0,
  chargeBonus: 0,
  removes: { horde: (index % 7) / 4, elite: (index % 5) / 4, vehicle: (index % 3) / 2, heavyVehicle: (index % 4) / 4, monster: 0.5 },
  sustainedLoss: (index % 9) / 10,
})

const lists = (catalogueName: string, count: number, offset = 0) =>
  Array.from({ length: count }, (_, list) => ({
    id: `${catalogueName}-${list}`,
    catalogueName,
    units: Array.from({ length: 8 + (list % 6) }, (_unit, index) => unit(offset + list * 3 + index)),
  }))

describe('calibrate', () => {
  it('draws the same smaller lists every run, each within its points', () => {
    const tournament = lists('Xenos - Necrons', 5)
    const drawn = calibrationLists(tournament)
    expect(calibrationLists(tournament)).toEqual(drawn)
    for (const list of drawn) expect(list.units.reduce((total, member) => total + member.points, 0)).toBeLessThanOrEqual(list.size)
  })

  it('takes back a nearby aura’s part in a drawn unit’s durability when the unit bringing it is not drawn', () => {
    const reanimator = {
      ...unit(1),
      name: 'Canoptek Reanimator',
      points: 700,
      supports: ['Immortals'],
      entries: [{ entry: 1, name: 'Canoptek Reanimator', wargear: [] }],
    }
    const immortals = {
      ...unit(2),
      name: 'Immortals',
      points: 100,
      sustainedLoss: 0.2,
      recovery: ['Reanimation Protocols', 'Nanoscarab Reanimation Beam'],
      supportedBy: [{ name: 'Canoptek Reanimator', rule: 'Nanoscarab Reanimation Beam', sustainedLoss: 0.3, entry: 1 }],
      entries: [{ entry: 2, name: 'Immortals', wargear: [] }],
    }
    const drawn = calibrationLists([{ id: 'list', catalogueName: 'Xenos - Necrons', units: [reanimator, immortals] }])
    const at = (size: number) => drawn.find((list) => list.size === size)!.units.find((member) => member.name === 'Immortals')
    expect([at(2000)?.sustainedLoss, at(600)?.sustainedLoss, at(600)?.recovery, at(600)?.supportedBy]).toEqual([
      0.2,
      0.3,
      ['Reanimation Protocols'],
      undefined,
    ])
  })

  it(`keys a catalogue or parent only once it has ${MIN_PEERS} lists, so a chapter with fewer is placed among every chapter`, () => {
    const { peers } = calibrate(
      calibrationLists([
        ...lists('Imperium - Adeptus Astartes - Blood Angels', MIN_PEERS),
        ...lists('Imperium - Adeptus Astartes - Ultramarines', MIN_PEERS - 1, 500),
      ]),
    )
    expect(Object.keys(peers[2000])).toEqual(['', 'Imperium - Adeptus Astartes', 'Imperium - Adeptus Astartes - Blood Angels'])
  })

  it("centres a faction's category quantiles on every faction's, as grading places its lists", () => {
    const necrons = lists('Xenos - Necrons', MIN_PEERS)
    const { peers } = calibrate(calibrationLists([...necrons, ...lists('Xenos - Orks', MIN_PEERS, 900)]))
    const averages = necrons.map(
      (list) =>
        placement(list.units, 2000, peers[2000]['Xenos - Necrons']!, peers[2000]['']).categories.find(
          (category) => category.key === 'damage',
        )!.average!,
    )
    expect(peers[2000]['Xenos - Necrons']!.categories.damage).toEqual(quantiles(averages))
  })
})
