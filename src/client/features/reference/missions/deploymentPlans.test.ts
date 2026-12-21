import { describe, expect, it } from 'vitest'
import type { BaseNeed } from '../../rosters/builder/baseNeeds'
import { plannedBases } from './deploymentPlanModel'
import { groupComplete, layoutFit, planFit, plannerGroups } from './deploymentPlans'
import type { PlannerUnit } from './useRosterBases'

const need = (count: number | null, ...sizes: BaseNeed['sizes']): BaseNeed => ({ count, sizes, who: null })
const unit = (pick: number, needs: BaseNeed[] | null, models: number): PlannerUnit => ({
  pick,
  name: 'Unit',
  bases: plannedBases(needs, models),
})
/** A plan of these units saved as the planner draws them now. */
const planOf = (unitsChanged: boolean, units: PlannerUnit[]) => ({
  unitsChanged,
  placements: {
    units: units.map((each) => ({ pick: each.pick, models: each.bases!.map((base, index) => ({ x: index, y: 2, base: base.key })) })),
  },
})

describe('whether a saved plan still places its roster', () => {
  const squad = unit(0, [need(4, { diameter: 32 }), need(1, { diameter: 40 })], 5)
  const tank = unit(2, [need(1, 'hull')], 1)
  const plan = planOf(false, [squad, tank])

  it('fits while the roster’s units are unchanged and every placed unit expands to the same bases', () => {
    expect(planFit(plan, [squad, unit(1, [need(3, { diameter: 25 })], 3), tank])).toBe('fits')
  })

  it('is stale once the roster’s units change', () => {
    expect(planFit(planOf(true, [squad, tank]), [squad, tank])).toBe('stale')
  })

  it('is stale when a unit’s bases change while the stored units stay the same', () => {
    const bigger = unit(0, [need(4, { diameter: 40 }), need(1, { diameter: 40 })], 5)
    expect(planFit(plan, [bigger, tank])).toBe('stale')
    expect(planFit(plan, [unit(0, [need(5, { diameter: 32 }), need(1, { diameter: 40 })], 6), tank])).toBe('stale')
    expect(planFit(plan, [squad])).toBe('stale')
    // A unit that gained a model still starts with the bases the plan placed.
    expect(planFit(plan, [squad, unit(2, [need(2, 'hull')], 2)])).toBe('stale')
  })

  it('can’t tell while a placed unit’s bases are still loading', () => {
    expect(planFit(plan, [{ ...squad, bases: undefined }, tank])).toBe('unknown')
  })
})

describe('whether a saved plan was placed on the battlefield the board draws', () => {
  it('waits for the current layout where the server says the plan is on it but the device draws an older copy', () => {
    expect(layoutFit({ layoutChanged: false, layoutFingerprint: 'current' }, 'download')).toBe('waiting')
    expect(layoutFit({ layoutChanged: false, layoutFingerprint: 'current' }, 'current')).toBe('same')
  })

  it('is changed where the server says so, or can’t say and the device draws another', () => {
    expect(layoutFit({ layoutChanged: true, layoutFingerprint: 'old' }, 'old')).toBe('changed')
    expect(layoutFit({ layoutChanged: null, layoutFingerprint: 'old' }, 'current')).toBe('changed')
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
