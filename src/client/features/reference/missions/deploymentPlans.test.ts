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
  /** `squad-5` is a squad built one way, and `squad-10` the same datasheet built another. */
  const roster = (...names: string[]) => names.map((name) => `${name} ${name.split('-')[0]}`)
  /** Where each placed unit's models end up, by the place it had. */
  const follow = (before: string[], placed: number[], now: string[]) =>
    Object.fromEntries(
      followUnits(
        { units: placed.map((pick) => ({ pick, models: [{ x: pick, y: 0, base: 'r32' }] })), lineup: roster(...before) },
        roster(...now),
      ).map(({ pick, models }) => [models[0]!.x, pick]),
    )

  it('follow their units to their new places, and leave with one that is gone', () => {
    expect(follow(['captain', 'squad', 'squad', 'rhino'], [0, 1, 2, 3], ['squad', 'squad', 'scouts', 'captain'])).toEqual({
      0: 3,
      1: 0,
      2: 1,
    })
  })

  it('stay with the squad they were placed for, whichever of its datasheet goes', () => {
    expect(follow(['squad-5', 'squad-10'], [0, 1], ['squad-10'])).toEqual({ 1: 0 })
    expect(follow(['squad-5', 'squad-10'], [0, 1], ['squad-10', 'squad-5'])).toEqual({ 0: 1, 1: 0 })
    expect(follow(['captain', 'squad', 'squad'], [1, 2], ['squad', 'squad'])).toEqual({ 1: 0, 2: 1 })
  })

  it('stay with a squad beside one built alike that is not placed, when another unit changes', () => {
    expect(follow(['squad', 'squad', 'squad-10'], [1, 2], ['squad', 'squad', 'squad-20'])).toEqual({ 1: 1, 2: 2 })
  })

  it('stay with their own squad of two built alike when another unit moves past them', () => {
    expect(follow(['squad', 'captain', 'squad'], [2], ['captain', 'squad', 'squad'])).toEqual({ 2: 2 })
    expect(follow(['squad', 'captain', 'squad'], [0, 1, 2], ['captain', 'squad', 'squad'])).toEqual({ 0: 1, 1: 0, 2: 2 })
    // One of them gone, the captain between them tells which.
    expect(follow(['squad', 'captain', 'squad'], [0, 1, 2], ['captain', 'squad'])).toEqual({ 1: 0, 2: 1 })
  })

  it('stay with units built otherwise since, in order', () => {
    expect(follow(['captain', 'squad-5', 'squad-10'], [1, 2], ['squad-6', 'squad-11'])).toEqual({ 1: 0, 2: 1 })
  })

  it('go by their places in a plan saved before it held the lineup', () => {
    const units = [{ pick: 1, models: [{ x: 1, y: 0, base: 'r32' }] }]
    expect(followUnits({ units }, roster('squad', 'captain'))).toEqual(units)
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
