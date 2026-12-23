import { expect, it } from 'vitest'
import { killScores, rosterDrops, saveSpread, type UnitDefences } from './rosterStats'
import type { MissionAward } from './scoring'

const NONE = { ranged: null, melee: null }
const unit = (
  name: string,
  models: number,
  wounds: number,
  save = 3,
  invulnerable: { ranged: number | null; melee: number | null } = NONE,
) => ({ name, groups: [{ models, wounds, save, invulnerable }] }) satisfies UnitDefences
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
  expect(saveSpread([unit('Knight', 1, 22, 3, ranged), unit('Armiger', 1, 14, 3, ranged), unit('Tank', 2, 10)])).toEqual([
    { save: 3, invulnerable: ranged, models: 2, wounds: 36 },
    { save: 3, invulnerable: NONE, models: 2, wounds: 20 },
  ])
})

it('caps a fixed card over the battle and a tactical one each time it scores', () => {
  const big = card('big', each, { entity: 'model', characteristic: 'wounds', min: 10 })
  const horde = card('horde', each, { entity: 'unit', characteristic: 'starting-strength', min: 13 })
  // The squad's leader takes it over 13 models.
  const led = { name: 'Led', groups: [...unit('Boyz', 12, 1).groups, ...unit('Boss', 1, 6).groups] }
  const { scores } = killScores([big, horde], [unit('Tanks', 6, 12), led], () => 20)
  expect(scores.map(({ key, targets, fixed, tactical }) => [key, targets, fixed, tactical])).toEqual([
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
