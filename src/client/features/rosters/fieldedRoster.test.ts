import { describe, expect, it } from 'vitest'
import type { BattleView } from '../../../core/battleView'
import { fieldedRoster } from './fieldedRoster'

describe('fielded roster snapshots', () => {
  it('reads the roster embedded in the battle view', () => {
    const snapshot = { id: 'roster', name: 'Fielded name', text: 'Fielded units' }
    const view = { players: [{ roster: snapshot }] } as BattleView

    expect(fieldedRoster(view, 'roster')).toBe(snapshot)
    expect(fieldedRoster(view, 'another-roster')).toBeNull()
  })

  it('reads a sealed roster without a saved-list identifier from its player seat', () => {
    const snapshot = { name: 'Sealed name', text: 'Sealed units' }
    const view = { players: [{ id: 'player', roster: snapshot }] } as BattleView

    expect(fieldedRoster(view, 'player')).toBe(snapshot)
  })

  it('shows a split unit whole, with the units attached to either half attached to it', () => {
    const squad = { key: '0-squad', name: 'Squad', points: 100, models: 10 }
    const half = { splitFrom: { key: '0-squad' }, points: 50, models: 5 }
    const units = [
      { ...half, key: '0-squad', name: 'Squad, half 1' },
      { key: '1-captain', name: 'Captain', attachedTo: '0-half-2' },
      { ...half, key: '0-half-2', name: 'Squad, half 2' },
    ]
    const view = {
      players: [{ id: 'player', roster: { name: 'Army', built: {} }, units, splitOriginals: [squad] }],
    } as unknown as BattleView

    expect(fieldedRoster(view, 'player')?.built?.units).toEqual([squad, { key: '1-captain', name: 'Captain', attachedTo: '0-squad' }])
  })
})
