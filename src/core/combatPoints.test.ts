import { expect, it } from 'vitest'
import { pointsRemoved } from './combatPoints'

const squad = { points: 100, models: 5 }
const leader = { points: 80, models: 1 }

it('counts a leader’s model at its own points, which the mean models lost would not', () => {
  // Half the time only two of the squad fall; the other half, the whole unit does.
  const kills = [0, 0, 0.5, 0, 0, 0, 0.5]
  expect(pointsRemoved({ kills }, [{ models: 5 }, { models: 1 }], [0, 1], [squad, leader])).toBeCloseTo(0.5 * 40 + 0.5 * 180, 9)
})

it('shares a squad’s points between the models it was fielded with, not those still standing', () => {
  expect(pointsRemoved({ kills: [0, 0, 1] }, [{ models: 2 }], [0], [squad])).toBeCloseTo(40, 9)
})

it('follows the order the groups fall in, whichever member each belongs to', () => {
  expect(pointsRemoved({ kills: [0, 1, 0, 0] }, [{ models: 1 }, { models: 2 }], [1, 0], [squad, leader])).toBeCloseTo(80, 9)
})
