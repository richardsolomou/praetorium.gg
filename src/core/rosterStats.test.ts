import { expect, it } from 'vitest'
import { datasheetFixture } from './datasheet.fixtures'
import {
  deployments,
  durability,
  killScores,
  measuredUnits,
  rosterDefences,
  rosterDrops,
  rosterFigures,
  type UnitDefences,
  unitsByMove,
} from './rosterStats'
import type { MissionAward } from './scoring'

const NONE = { ranged: null, melee: null }
const unit = (
  name: string,
  models: number,
  wounds: number,
  save = 3,
  invulnerable: { ranged: number | null; melee: number | null } = NONE,
) => ({ name, groups: [{ datasheet: name, models, wounds, toughness: 10, save, invulnerable }] }) satisfies UnitDefences
const award = (extra: Partial<MissionAward>): MissionAward => ({
  id: 'award',
  vp: 4,
  per: 'each',
  max: null,
  mode: 'fixed',
  group: null,
  criteria: null,
  trigger: { timing: 'end-of-turn', phase: null, playerTurn: 'either', roundMin: null, roundMax: null },
  ...extra,
})
const each = [award({}), award({ mode: 'tactical', vp: 5, max: 5 })]
const card = (
  key: string,
  awards: MissionAward[],
  noEnemy?: { entity: 'model' | 'unit'; characteristic: 'wounds' | 'starting-strength'; min: number },
) => ({
  key,
  name: key,
  awards,
  whenDrawn: noEnemy ? { noEnemy } : null,
})

it('counts an attached unit, and a unit in a transport with it, as one drop', () => {
  const units = [{ key: 0 }, { key: 1, attachedTo: 0 }, { key: 2 }, { key: 3 }]
  expect(rosterDrops(units, (key) => key === 3)).toBe(2)
})

it('keeps models apart where only one kind of attack meets their invulnerable save', () => {
  const ranged = { ranged: 5, melee: null }
  const spread = durability([unit('Knight', 1, 22, 3, ranged), unit('Armiger', 1, 14, 3, ranged), unit('Tank', 2, 10)])
  expect(spread.map(({ invulnerable, models, wounds, datasheets }) => ({ invulnerable, models, wounds, datasheets }))).toEqual([
    { invulnerable: ranged, models: 2, wounds: 36, datasheets: ['Knight', 'Armiger'] },
    { invulnerable: NONE, models: 2, wounds: 20, datasheets: ['Tank'] },
  ])
})

it('caps a fixed card over the battle and a tactical one each time it scores', () => {
  const big = card('big', each, { entity: 'model', characteristic: 'wounds', min: 10 })
  const horde = card('horde', each, { entity: 'unit', characteristic: 'starting-strength', min: 13 })
  // The squad's leader takes it over 13 models.
  const led = { name: 'Led', groups: [...unit('Boyz', 12, 1).groups, ...unit('Boss', 1, 6).groups] }
  const { scores } = killScores([big, horde], [unit('Tanks', 6, 12), led], () => 20)
  expect(scores.map(({ key, targets, fixed, tactical }) => [key, targets.length, fixed, tactical])).toEqual([
    ['big', 6, 20, 5],
    ['horde', 1, 4, 5],
  ])
})

it('names a card scored for kills whose count is not recorded, and leaves out cards scored for anything else', () => {
  const held = card('held', [award({ trigger: { ...award({}).trigger, playerTurn: 'your-turn' } })])
  expect(killScores([card('kills', each), held], [unit('Tank', 1, 12)], () => null)).toEqual({
    scores: [],
    uncalculated: [{ key: 'kills', name: 'kills' }],
  })
})

const fielded = (
  name: string,
  models: number,
  [move, wounds, control]: [string, string, string],
  companions: ReturnType<typeof member>[] = [],
) => ({
  ...member(name, models, [move, wounds, control]),
  companions,
  attachmentErrors: [],
})
function member(name: string, models: number, [move, wounds, control]: [string, string, string]) {
  const values = Object.entries({ M: move, T: '4', Sv: '3+', W: wounds, OC: control }).map(([key, value]) => ({ name: key, value }))
  const selected = datasheetFixture({ name, profiles: [{ id: name, name, type: 'Unit', values }] })
  return { selected, models, carriers: [{ name, modelProfileIds: [name], models, weapons: [] }], rules: [] }
}

it('counts an attached unit as one, moves it as its slowest model and names a leader’s own defences', () => {
  const units = measuredUnits(
    ['Squad with Captain', 'Bomber'],
    [fielded('Squad', 5, ['6"', '2', '2'], [member('Captain', 1, ['5"', '6', '1'])]), fielded('Bomber', 1, ['-', '12', '-'])],
  )
  const figures = rosterFigures(units)
  // A dash is no objective control, not a datasheet that can't be read.
  expect(Object.values(figures).map(({ total }) => total)).toEqual([2, 7, 28, 11])
  expect(Object.values(figures).flatMap(({ uncounted }) => uncounted)).toEqual([])
  expect(unitsByMove(units).map(({ move, units: names }) => [move, names])).toEqual([
    ['5"', ['Squad with Captain']],
    ['-', ['Bomber']],
  ])
  expect(durability(rosterDefences(units).units)[0]!.datasheets).toEqual(['Squad', 'Captain', 'Bomber'])
})

it('names a unit it cannot read beside the totals that leave it out', () => {
  const figures = rosterFigures(measuredUnits(['Squad', 'Gone'], [fielded('Squad', 5, ['6"', '2', '2']), null]))
  expect(figures.units).toEqual({ total: 2, uncounted: [] })
  expect(figures.wounds).toEqual({ total: 10, uncounted: ['Gone'] })
})

it('gives an attached unit only the deployment every part of it has', () => {
  const deepStrike = { formationOptions: ['deep-strike'], prebattleRules: [] }
  const held = deployments([
    { key: 0, ...deepStrike },
    { key: 1, attachedTo: 0, ...deepStrike },
    { key: 2, formationOptions: [], prebattleRules: ['infiltrators'] },
    { key: 3, attachedTo: 2, ...deepStrike },
    { key: 4, embarkedIn: 5 },
    { key: 5 },
  ])
  expect(held).toEqual({ 'deep-strike': [0], infiltrators: [], scouts: [], embarked: [4] })
})
