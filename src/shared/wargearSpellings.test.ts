import { describe, expect, it } from 'vitest'
import { vsSpelling } from './wargearSpellings'

describe('vsSpelling', () => {
  // BSData holds a Recon drone as a piece of its own with the cannon inside it: spelling the cannon as the drone counts it twice.
  it('keeps a weapon held inside a drone apart from the drone', () => {
    expect(vsSpelling('Drone burst cannon', new Set(['recon-drone']))).toBe('drone-burst-cannon')
  })
})
