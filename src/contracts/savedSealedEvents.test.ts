import { expect, it } from 'vitest'
import { lacksGroup } from './savedSealedEvents'

it('drops an event saved without a group', () => {
  expect([lacksGroup({ name: 'Autumn tournament' }), lacksGroup({ kind: 'tournament', group: null })]).toEqual([true, true])
})

it('keeps an event that names its group', () => {
  expect(lacksGroup({ group: { token: 'group', name: 'Tuesdays' } })).toBe(false)
})

it('keeps a saved answer that there is no such event', () => {
  expect(lacksGroup(null)).toBe(false)
})
