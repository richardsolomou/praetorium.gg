import { describe, expect, it } from 'vitest'
import type { BaseNeed } from '../../rosters/builder/baseNeeds'
import { plannedBases } from './deploymentPlanner'
import { planFit } from './deploymentPlans'
import type { PlannerUnit } from './useRosterBases'

const need = (count: number | null, ...sizes: BaseNeed['sizes']): BaseNeed => ({ count, sizes, who: null })
const unit = (pick: number, needs: BaseNeed[] | null, models: number): PlannerUnit => ({
  pick,
  name: 'Unit',
  bases: plannedBases(needs, models),
})
/** A plan of these units saved as the planner draws them now. */
const planOf = (rosterVersion: number, units: PlannerUnit[]) => ({
  rosterVersion,
  placements: {
    units: units.map((each) => ({ pick: each.pick, models: each.bases!.map((base, index) => ({ x: index, y: 2, base: base.key })) })),
  },
})

describe('whether a saved plan still places its roster', () => {
  const squad = unit(0, [need(4, { diameter: 32 }), need(1, { diameter: 40 })], 5)
  const tank = unit(2, [need(1, 'hull')], 1)
  const plan = planOf(7, [squad, tank])

  it('fits the version it was made on while every placed unit expands to the same bases', () => {
    expect(planFit(plan, 7, [squad, unit(1, [need(3, { diameter: 25 })], 3), tank])).toBe('fits')
  })

  it('is stale on another roster version', () => {
    expect(planFit(plan, 8, [squad, tank])).toBe('stale')
  })

  it('is stale when a unit’s bases change while the version stays the same', () => {
    const bigger = unit(0, [need(4, { diameter: 40 }), need(1, { diameter: 40 })], 5)
    expect(planFit(plan, 7, [bigger, tank])).toBe('stale')
    expect(planFit(plan, 7, [unit(0, [need(5, { diameter: 32 }), need(1, { diameter: 40 })], 6), tank])).toBe('stale')
    expect(planFit(plan, 7, [squad])).toBe('stale')
  })

  it('can’t tell while a placed unit’s bases are still loading', () => {
    expect(planFit(plan, 7, [{ ...squad, bases: undefined }, tank])).toBe('unknown')
  })
})
