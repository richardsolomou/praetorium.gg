import { expect, it } from 'vitest'
import type { UnitState } from '../../../core/battle'
import { datasheetFixture } from '../../../core/datasheet.fixtures'
import { armyThreats, rowProjections, survivingUnits, threatReach } from './threats'

const unit = (index: number, entryId: string, extra: Partial<UnitState> = {}): UnitState => ({
  key: `${index}-${entryId}`,
  name: entryId,
  entryId,
  points: 100,
  models: 5,
  alive: 5,
  damage: 0,
  destroyed: false,
  deployed: true,
  formation: 'battlefield',
  ...extra,
})

const projection = (move: string, range?: string) => ({
  selected: datasheetFixture({
    profiles: [
      { id: 'model', name: 'Model', type: 'Unit', values: [{ name: 'M', value: move }] },
      ...(range ? [{ id: 'gun', name: 'Gun', type: 'Ranged Weapons', values: [{ name: 'Range', value: range }] }] : []),
    ],
  }),
  companions: [],
})

it('asks for each surviving unit once, with a leader whose bodyguard is gone standing alone', () => {
  const units = [unit(0, 'squad'), unit(1, 'captain', { attachedTo: '0-squad' }), unit(2, 'tank', { destroyed: true }), unit(3, 'bikes')]
  const picks = [{ entryId: 'squad' }, { entryId: 'captain', attachedTo: 0 }, { entryId: 'tank' }, { entryId: 'bikes' }]
  const { rows, requests } = survivingUnits(units, picks)
  expect(rows.map((row) => row.name)).toEqual(['squad with captain', 'bikes'])
  expect(requests).toMatchObject([{ pickIndices: [0, 3], inactivePicks: [2] }])

  const alone = survivingUnits([{ ...units[0]!, destroyed: true }, units[1]!], picks)
  expect(alone.rows.map((row) => row.name)).toEqual(['captain'])
  expect(alone.requests[0]!.picks[1]!.attachedTo).toBeUndefined()
})

it('puts the furthest-reaching unit first and a unit without a datasheet last', () => {
  const units = [unit(0, 'squad'), unit(1, 'bikes'), { ...unit(2, 'old'), entryId: undefined }]
  const { rows } = survivingUnits(units, [{ entryId: 'squad' }, { entryId: 'bikes' }, { entryId: 'old' }])
  const threats = armyThreats(rows, [projection('6"', '24"'), projection('12"', '24"')])
  expect(threats.map(({ name, move, range }) => [name, move, range])).toEqual([
    ['bikes', 12, 24],
    ['squad', 6, 24],
    ['old', null, null],
  ])
})

it('gives a unit off the battlefield no total and lists it after the units on it', () => {
  const units = [unit(0, 'reserve', { formation: 'strategic-reserves' }), unit(1, 'squad')]
  const { rows } = survivingUnits(units, [{ entryId: 'reserve' }, { entryId: 'squad' }])
  const threats = armyThreats(rows, [projection('12"', '24"'), projection('6"', '24"')])
  expect(threats.map((threat) => [threat.name, threatReach(threat)])).toEqual([
    ['squad', 30],
    ['reserve', null],
  ])
})

// A squad of four riflemen and a gunner, split with the gunner in the half its captain is with.
const picks = [{ entryId: 'squad' }, { entryId: 'captain', attachedTo: 0 }, { entryId: 'bikes' }]
const lines = (riflemen: number, gunners: number) => [
  { name: 'Trooper', models: riflemen, wargear: riflemen ? [{ name: 'Rifle', count: riflemen }] : [] },
  { name: 'Gunner', models: gunners, wargear: gunners ? [{ name: 'Lance', count: gunners }] : [] },
]
const wargear = [
  { name: 'Rifle', count: 4 },
  { name: 'Lance', count: 1 },
]
const original = { ...unit(0, 'squad'), modelLines: lines(4, 1), wargear }
const half = (key: string, riflemen: number, gunners: number, extra: Partial<UnitState> = {}) =>
  unit(0, 'squad', {
    key,
    name: `squad, half ${key === '0-squad' ? 1 : 2}`,
    splitFrom: { key: '0-squad' },
    models: riflemen + gunners,
    alive: riflemen + gunners,
    modelLines: lines(riflemen, gunners),
    wargear: lines(riflemen, gunners).flatMap((line) => line.wargear),
    ...extra,
  })
const split = (first: Partial<UnitState> = {}, second: Partial<UnitState> = {}) => [
  half('0-squad', 3, 0, first),
  unit(1, 'captain', { attachedTo: '0-half-2', models: 1, alive: 1 }),
  unit(2, 'bikes'),
  half('0-half-2', 1, 1, second),
]

it('reads each half of a led squad as it stands, its captain with one half alone', () => {
  const { rows, requests } = survivingUnits(split(), picks, [original])
  expect(rows.map((row) => row.name)).toEqual(['squad, half 1', 'bikes', 'squad, half 2 with captain'])
  const read = rows.map((row) => requests[row.read!.request]!).map(({ picks: asked, pickIndices }) => [pickIndices, asked[1]!.attachedTo])
  expect(read).toEqual([
    [[0], undefined],
    [[2], 0],
    [[0], 0],
  ])
  expect(requests.every(({ inactivePicks }) => !inactivePicks.length)).toBe(true)
})

it('leaves a captain whose half fell alone while the other half stands', () => {
  const { rows, requests } = survivingUnits(split({}, { destroyed: true }), picks, [original])
  expect(rows.map((row) => row.name)).toEqual(['squad, half 1', 'captain', 'bikes'])
  expect(requests[rows[1]!.read!.request]).toMatchObject({ pickIndices: [1], inactivePicks: [] })
  expect(requests[rows[1]!.read!.request]!.picks[1]!.attachedTo).toBeUndefined()
})

it('gives a half the range of the weapons its own models carry', () => {
  const gun = (id: string, count: number, range: string) => ({
    id,
    name: id,
    type: 'Ranged Weapons',
    count,
    values: [{ name: 'Range', value: range }],
  })
  const squad = {
    ...projection('6"'),
    selected: datasheetFixture({
      profiles: [
        { id: 'model', name: 'Model', type: 'Unit', values: [{ name: 'M', value: '6"' }] },
        gun('Rifle', 4, '24"'),
        gun('Lance', 1, '36"'),
      ],
    }),
    carriers: [
      { name: 'Trooper', models: 4, modelProfileIds: ['model'], weapons: [{ name: 'Rifle', count: 4, profileIds: ['Rifle'] }] },
      { name: 'Gunner', models: 1, modelProfileIds: ['model'], weapons: [{ name: 'Lance', count: 1, profileIds: ['Lance'] }] },
    ],
  }
  const { rows, requests } = survivingUnits(split(), picks, [original])
  const answers = requests.map(({ pickIndices }) => pickIndices.map((index) => (index === 0 ? squad : projection('12"', '18"'))))
  expect(armyThreats(rows, rowProjections(rows, answers)).map(({ name, range }) => [name, range])).toEqual([
    ['squad, half 2 with captain', 36],
    ['squad, half 1', 24],
    ['bikes', 18],
  ])
})
