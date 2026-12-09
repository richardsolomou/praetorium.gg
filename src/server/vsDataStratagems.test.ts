import { expect, it } from 'vitest'
import type { VsDataStratagem } from '../shared/vsData'
import { unfiledStratagems } from './vsDataStratagems'

const stratagem = (id: string, facts: Partial<VsDataStratagem> = {}): VsDataStratagem => ({
  id,
  name: id,
  detachment: 'Blood Legion',
  cp: 1,
  phases: ['shooting'],
  turn: 'any',
  type: 'battle-tactic',
  limit: null,
  ...facts,
})

it('types each Detachment Stratagem no pool files as the rules version’s own release types it, then the base’s', () => {
  const own = [stratagem('blood.shroud', { cp: 2, limit: 'battle', windows: [{ phase: 'shooting', turn: 'opponent' }] })]
  const base = [
    stratagem('blood.shroud'),
    stratagem('blood.rage', { phases: ['fight'], turn: 'own' }),
    stratagem('blood.filed'),
    stratagem('core.reroll', { detachment: null }),
  ]
  expect(Object.fromEntries(unfiledStratagems([own, base], new Set(['blood.filed'])))).toEqual({
    'blood.shroud': {
      key: 'blood.shroud',
      name: 'blood.shroud',
      cp: 2,
      limit: 'battle',
      phases: ['shooting'],
      turn: 'either',
      windows: [{ phase: 'shooting', turn: 'opponent-turn' }],
    },
    'blood.rage': { key: 'blood.rage', name: 'blood.rage', cp: 1, limit: 'phase', phases: ['fight'], turn: 'your-turn' },
  })
})
