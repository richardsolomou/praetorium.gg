import { describe, expect, it } from 'vitest'
import type { BaseNeed } from '../../rosters/builder/baseNeeds'
import { plannedBases } from './deploymentPlanModel'
import { followUnits, groupComplete, plannerGroups } from './deploymentPlans'
import type { PlannerUnit } from './useRosterBases'

const need = (count: number | null, ...sizes: BaseNeed['sizes']): BaseNeed => ({ count, sizes, who: null })
const unit = (pick: number, needs: BaseNeed[] | null, models: number): PlannerUnit => ({
  pick,
  name: 'Unit',
  bases: plannedBases(needs, models),
})

describe('a saved plan’s placements on a roster that changed', () => {
  const at = (pick: number, name: string | undefined, x: number) => ({
    pick,
    entry: name?.split('-')[0],
    build: name,
    models: [{ x, y: 0, base: 'r32' }],
  })
  const now = (...names: string[]) => names.map((name) => ({ entry: name.split('-')[0]!, build: name }))

  it('follow their units to their new places, and leave with one that is gone', () => {
    const saved = [at(0, 'captain', 1), at(1, 'squad', 2), at(2, 'squad', 3), at(3, 'rhino', 4)]
    expect(followUnits(saved, now('squad', 'squad', 'scouts', 'captain'))).toEqual([
      at(3, 'captain', 1),
      at(0, 'squad', 2),
      at(1, 'squad', 3),
    ])
  })

  it('find the squad built as theirs was before another of the same datasheet', () => {
    const saved = [at(0, 'squad-5', 1), at(1, 'squad-10', 2)]
    expect(followUnits(saved, now('squad-10'))).toEqual([at(0, 'squad-10', 2)])
    expect(followUnits(saved, now('squad-10', 'squad-5'))).toEqual([at(1, 'squad-5', 1), at(0, 'squad-10', 2)])
  })

  it('keep the order of squads built alike as a unit before them goes', () => {
    const saved = [at(1, 'squad', 1), at(2, 'squad', 2), at(3, 'rhino', 3)]
    expect(followUnits(saved, now('squad', 'squad', 'rhino'))).toEqual([at(0, 'squad', 1), at(1, 'squad', 2), at(2, 'rhino', 3)])
  })

  it('stay with a unit built otherwise since, beside one that was not', () => {
    const saved = [at(0, 'squad-5', 1), at(1, 'squad-10', 2)]
    expect(followUnits(saved, now('squad-5', 'squad-10b'))).toEqual(saved)
  })

  it('go by their places in a plan saved before it held datasheets', () => {
    const saved = [at(0, undefined, 1), at(1, 'squad', 2)]
    expect(followUnits(saved, now('squad', 'captain'))).toEqual(saved)
  })
})

describe('the units the planner places as one', () => {
  const squad = { ...unit(0, [need(5, { diameter: 32 })], 5), name: 'Intercessor Squad' }
  const captain = { ...unit(1, [need(1, { diameter: 40 })], 1), name: 'Captain', host: 0 }
  const tank = { ...unit(2, [need(1, 'hull')], 1), name: 'Tank' }

  it('joins an attached unit to its host, host first, and leaves the rest alone', () => {
    const [group, alone] = plannerGroups([squad, captain, tank])
    expect(group).toMatchObject({ pick: 0, name: 'Intercessor Squad + Captain', members: [squad, captain] })
    expect(group!.bases).toEqual([...squad.bases!, ...captain.bases!])
    expect(alone).toMatchObject({ pick: 2, name: 'Tank', members: [tank] })
  })

  it('waits for every member to load, and stands a unit whose host is gone on its own', () => {
    expect(plannerGroups([squad, { ...captain, bases: undefined }])[0]!.bases).toBeUndefined()
    expect(plannerGroups([captain, tank]).map((group) => group.pick)).toEqual([1, 2])
  })

  it('counts a group down once each member with bases is placed, never a unit with no bases placed', () => {
    const [group] = plannerGroups([squad, captain])
    const placed =
      (...picks: number[]) =>
      (pick: number) =>
        picks.includes(pick)
    expect([groupComplete(group!, placed(0)), groupComplete(group!, placed(0, 1))]).toEqual([false, true])
    const [loading] = plannerGroups([{ ...tank, bases: undefined }])
    const [failed] = plannerGroups([{ ...tank, bases: undefined, failed: true }])
    expect([groupComplete(loading!, placed()), groupComplete(failed!, placed())]).toEqual([false, false])
    expect(groupComplete(plannerGroups([squad, { ...captain, bases: undefined }])[0]!, placed(0))).toBe(true)
  })
})
