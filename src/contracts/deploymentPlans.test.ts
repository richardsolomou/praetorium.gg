import { describe, expect, it } from 'vitest'
import { deploymentPlacementsSchema } from './deploymentPlans'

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

it('keeps ranges and circles at 6 or 8 inches only', () => {
  const placements = { units: [{ pick: 0, models: [model], range: 8 }], circles: [{ x: 20, y: 30, range: 6 }] }
  expect(deploymentPlacementsSchema.parse(placements)).toEqual(placements)
  expect(accepts([{ pick: 0, models: [model], range: 7 }])).toBe(false)
  expect(deploymentPlacementsSchema.safeParse({ units: [], circles: [{ x: 20, y: 30, range: 9 }] }).success).toBe(false)
})

it('keeps a unit outside the roster by its name, with at least one model', () => {
  const placements = { units: [], added: [{ name: 'Spore Mines', models: [model], range: 8 }] }
  expect(deploymentPlacementsSchema.parse(placements)).toEqual(placements)
  expect(deploymentPlacementsSchema.safeParse({ units: [], added: [{ name: 'Spore Mines', models: [] }] }).success).toBe(false)
  expect(deploymentPlacementsSchema.safeParse({ units: [], added: [{ name: 'Spore\u0000', models: [model] }] }).success).toBe(false)
})

// Postgres refuses a NUL in text, and the failed write's error would carry the plan into the logs.
it('refuses a NUL in a lineup or a base', () => {
  expect(deploymentPlacementsSchema.safeParse({ units: [], lineup: ['squad\u0000'] }).success).toBe(false)
  expect(accepts([{ pick: 0, models: [{ ...model, base: 'r32\u0000' }] }])).toBe(false)
})
