import { expect, it } from 'vitest'
import { wholeTally } from './discoveryFilters'

it('reads a partial Discover tally as none, so its choices stay selectable with no count, and keeps a whole one', () => {
  const whole = { source: { community: 2, played: 3 } }
  expect([wholeTally({ source: { community: 2 }, partial: true as const }), wholeTally(whole)]).toEqual([null, whole])
})
