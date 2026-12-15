import { describe, expect, it } from 'vitest'
import { deploymentPlacementsSchema, deploymentPlanNameSchema } from './deploymentPlans'

const model = { x: 10, y: 4.5, base: 'r32' }
const accepts = (units: unknown) => deploymentPlacementsSchema.safeParse({ units }).success

describe('deployment placements, as a save sends them and a stored plan reads back', () => {
  it('accepts each unit placed once, in board inches', () => {
    expect(
      accepts([
        { pick: 0, models: [model, { ...model, x: 11.4 }] },
        { pick: 3, models: [{ x: 0, y: 44, base: 'stand-in' }] },
      ]),
    ).toBe(true)
  })

  it('refuses a unit placed twice', () => {
    expect(
      accepts([
        { pick: 2, models: [model] },
        { pick: 2, models: [model] },
      ]),
    ).toBe(false)
  })

  it('refuses a unit with no models, or a model far off any board', () => {
    expect(accepts([{ pick: 0, models: [] }])).toBe(false)
    expect(accepts([{ pick: 0, models: [{ ...model, x: 1e9 }] }])).toBe(false)
    expect(accepts([{ pick: 0, models: [{ ...model, base: '' }] }])).toBe(false)
  })
})

// Postgres refuses a NUL in text, and the failed write's error would carry the plan into the logs.
it('refuses a NUL in a plan’s name or a base', () => {
  expect(deploymentPlanNameSchema.safeParse('Hold\u0000the left').success).toBe(false)
  expect(accepts([{ pick: 0, models: [{ ...model, base: 'r32\u0000' }] }])).toBe(false)
})
